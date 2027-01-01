const { OHMYGPT_BASE_URL } = require('../constants');

class ProviderError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = options.status || null;
    this.provider = options.provider || null;
  }
}

function errorMessage(payload, fallback) {
  if (typeof payload?.error === 'string') return payload.error;
  if (payload?.error?.message) return String(payload.error.message);
  if (payload?.message) return String(payload.message);
  return fallback;
}

async function postJson(path, body, headers, options = {}) {
  const baseUrl = options.baseUrl || OHMYGPT_BASE_URL;
  const timeoutMs = options.timeoutMs || 180000;
  const fetchImpl = options.fetchImpl || fetch;
  let response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new ProviderError('模型响应超时，请稍后重试', {
        provider: options.provider,
      });
    }
    throw new ProviderError('无法连接 OhMyGPT，请检查网络后重试', {
      provider: options.provider,
    });
  }

  const costHeader = response.headers.get('x-cost-credits');
  const costCredits = costHeader != null && costHeader !== '' ? Number(costHeader) : null;
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {}

  if (!response.ok) {
    const fallback =
      response.status === 401 || response.status === 403
        ? 'OhMyGPT 拒绝了这次请求，请检查密钥'
        : `模型服务返回错误（HTTP ${response.status}）`;
    let message = errorMessage(payload, fallback);
    const key = headers['x-api-key'] || headers.Authorization?.replace(/^Bearer\s+/i, '');
    if (key) message = message.split(key).join('[redacted]');
    throw new ProviderError(message, {
      status: response.status,
      provider: options.provider,
    });
  }
  if (!payload || typeof payload !== 'object') {
    throw new ProviderError('模型服务返回了无法识别的内容', {
      provider: options.provider,
    });
  }
  return { payload, costCredits: Number.isFinite(costCredits) ? costCredits : null };
}

function parseSseBlock(block, onMeta) {
  let event = 'message';
  const dataLines = [];
  for (const rawLine of block.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.startsWith(':')) {
      const cost = line.match(/^:\s*x-cost-credits:\s*([0-9.]+)\s*$/i);
      if (cost) onMeta({ costCredits: Number(cost[1]) });
      continue;
    }
    if (line.startsWith('event:')) event = line.slice(6).trim() || 'message';
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
  }
  return { event, data: dataLines.join('\n') };
}

/**
 * POST and consume a provider-native Server-Sent Events response. The callback
 * receives each parsed JSON event; `[DONE]` is a terminator, not an event.
 * OhMyGPT puts the per-request cost in an SSE comment (`: x-cost-credits: N`),
 * so that value is captured separately to mirror the non-streaming header.
 */
async function postSse(path, body, headers, options = {}) {
  const baseUrl = options.baseUrl || OHMYGPT_BASE_URL;
  const timeoutMs = options.timeoutMs || 180000;
  const fetchImpl = options.fetchImpl || fetch;
  let response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...headers,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new ProviderError('模型响应超时，请稍后重试', { provider: options.provider });
    }
    throw new ProviderError('无法连接 OhMyGPT，请检查网络后重试', { provider: options.provider });
  }
  if (!response.ok) {
    let payload = null;
    try {
      payload = JSON.parse(await response.text());
    } catch {}
    const fallback =
      response.status === 401 || response.status === 403
        ? 'OhMyGPT 拒绝了这次请求，请检查密钥'
        : `模型服务返回错误（HTTP ${response.status}）`;
    let message = errorMessage(payload, fallback);
    const key = headers['x-api-key'] || headers.Authorization?.replace(/^Bearer\s+/i, '');
    if (key) message = message.split(key).join('[redacted]');
    throw new ProviderError(message, { status: response.status, provider: options.provider });
  }
  if (!response.body) throw new ProviderError('模型服务没有返回流', { provider: options.provider });

  let costCredits = null;
  const onMeta = (meta) => {
    if (Number.isFinite(meta.costCredits)) costCredits = meta.costCredits;
  };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  async function dispatchBlock(block) {
    if (!block.trim()) return;
    const { event, data } = parseSseBlock(block, onMeta);
    if (!data || data.trim() === '[DONE]') return;
    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      return;
    }
    await options.onEvent({ event, payload });
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(buffer)) !== null) {
        const block = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        await dispatchBlock(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) await dispatchBlock(buffer);
  } finally {
    reader.releaseLock();
  }
  return { costCredits };
}

module.exports = { postJson, postSse, ProviderError };
