const { SYSTEM_PROMPT } = require('../constants');
const { postJson, postSse, ProviderError } = require('./http');
const { normalizeClaudeUsage } = require('./usage');

/**
 * Claude native Messages adapter. A conversation is pinned to one model and
 * provider. cache_control is a request directive, never part of durable
 * history: the single ephemeral breakpoint is attached to the latest user
 * block for this request only. Earlier content is replayed byte-for-byte
 * without accumulating markers (Claude allows at most four per request).
 */
function withoutCacheControl(value) {
  if (Array.isArray(value)) return value.map(withoutCacheControl);
  if (!value || typeof value !== 'object') return value;
  const clean = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'cache_control') continue;
    clean[key] = withoutCacheControl(child);
  }
  return clean;
}

function textFromBlocks(blocks, type) {
  return blocks
    .filter((block) => block?.type === type)
    .map((block) => (type === 'thinking' ? block.thinking || '' : block.text || ''))
    .join('');
}

async function sendAnthropic({ apiKey, model, state = {}, userText, options = {} }) {
  // Also sanitize histories saved by older builds that persisted markers.
  const prior = Array.isArray(state.messages) ? withoutCacheControl(state.messages) : [];
  const requestUserMessage = {
    role: 'user',
    content: [
      {
        type: 'text',
        text: userText,
        cache_control: { type: 'ephemeral' },
      },
    ],
  };
  const storedUserMessage = {
    role: 'user',
    content: [{ type: 'text', text: userText }],
  };
  const messages = [...prior, requestUserMessage];
  const thinking = Boolean(options.thinking);
  const stream = Boolean(options.stream);
  const requestThinking = thinking ? { type: 'enabled', budget_tokens: 1024 } : undefined;
  const bodyBase = {
    model: model.pinnedModel,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages,
    ...(thinking ? { thinking: requestThinking } : {}),
  };

  if (stream) {
    let blocks = [];
    let streamUsage = null;
    let stopReason = null;
    let responseId = null;
    let responseModel = model.pinnedModel;
    const onDelta = options.onDelta;
    const { costCredits } = await postSse(
      '/v1/messages',
      { ...bodyBase, stream: true },
      { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      {
        ...options,
        provider: 'anthropic',
        onEvent: async ({ payload }) => {
          if (payload?.type === 'error' || payload?.error) {
            throw new ProviderError(payload.error?.message || 'Claude 流式请求失败', {
              provider: 'anthropic',
            });
          }
          switch (payload.type) {
            case 'message_start': {
              const message = payload.message || {};
              responseId = message.id || responseId;
              responseModel = message.model || responseModel;
              streamUsage = { ...(message.usage || {}) };
              break;
            }
            case 'content_block_start': {
              const block = structuredClone(payload.content_block || {});
              blocks[payload.index] = block;
              break;
            }
            case 'content_block_delta': {
              const block = blocks[payload.index];
              const delta = payload.delta || {};
              if (!block) break;
              if (delta.type === 'text_delta') {
                block.text = (block.text || '') + (delta.text || '');
                if (delta.text) await onDelta?.({ type: 'text', text: delta.text });
              } else if (delta.type === 'thinking_delta') {
                block.thinking = (block.thinking || '') + (delta.thinking || '');
                if (delta.thinking) await onDelta?.({ type: 'reasoning', text: delta.thinking });
              } else if (delta.type === 'signature_delta') {
                block.signature = (block.signature || '') + (delta.signature || '');
              }
              break;
            }
            case 'message_delta': {
              if (payload.delta?.stop_reason) stopReason = payload.delta.stop_reason;
              if (payload.usage) streamUsage = { ...(streamUsage || {}), ...payload.usage };
              break;
            }
            default:
              break;
          }
        },
      },
    );
    blocks = blocks.filter(Boolean);
    const assistantText = textFromBlocks(blocks, 'text');
    if (!assistantText) throw new ProviderError('Claude 没有返回可显示的文本', { provider: 'anthropic' });
    const reasoningText = textFromBlocks(blocks, 'thinking');
    return {
      state: {
        ...state,
        messages: [...prior, storedUserMessage, { role: 'assistant', content: blocks }],
      },
      assistantText,
      reasoningText,
      usage: normalizeClaudeUsage(streamUsage || {}),
      costCredits,
      meta: { responseId, responseModel, stopReason },
    };
  }

  const { payload, costCredits } = await postJson(
    '/v1/messages',
    bodyBase,
    { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    { ...options, provider: 'anthropic' },
  );
  if (!Array.isArray(payload.content)) {
    throw new ProviderError('Claude 返回了无法识别的内容', { provider: 'anthropic' });
  }
  const text = textFromBlocks(payload.content, 'text');
  if (!text) throw new ProviderError('Claude 没有返回可显示的文本', { provider: 'anthropic' });
  return {
    state: {
      ...state,
      messages: [
        ...prior,
        storedUserMessage,
        { role: 'assistant', content: payload.content },
      ],
    },
    assistantText: text,
    reasoningText: textFromBlocks(payload.content, 'thinking'),
    usage: normalizeClaudeUsage(payload.usage),
    costCredits,
    meta: {
      responseId: payload.id || null,
      responseModel: payload.model || model.pinnedModel,
      stopReason: payload.stop_reason || null,
    },
  };
}

module.exports = { sendAnthropic };
