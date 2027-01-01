const { OHMYGPT_BASE_URL, VENDORS, PREFERRED_MODELS } = require('../constants');

function priceScore(model) {
  const pricing = model.pricing || {};
  let entries = pricing.flat;
  if (!entries && Array.isArray(pricing.variants)) {
    entries = pricing.variants.find((v) => v.name === 'default')?.items ||
      pricing.variants[0]?.items;
  }
  if (!entries && Array.isArray(pricing.rules)) {
    entries = pricing.rules.filter((r) => !r.condition);
  }
  const input = (entries || []).find((e) => e.kind === 'text.input');
  return Number(input?.price_credits ?? Number.MAX_SAFE_INTEGER);
}

const NON_CHAT_PATTERN = /(?:^|[/-])(?:tts|transcribe|robotics|image|audio|live|embedding|nano-banana|veo|imagen)(?:[/-]|$)/i;

function isTextChatModel(model) {
  const modalities = model.modalities;
  if (!modalities || !Array.isArray(modalities.input) || !Array.isArray(modalities.output)) {
    return false;
  }
  if (!modalities.input.includes('text')) return false;
  // This client renders and replays text conversation. TTS, image generation
  // and audio-only models do not belong in the human-facing chat picker.
  if (!modalities.output.length || modalities.output.some((m) => m !== 'text')) return false;
  return !NON_CHAT_PATTERN.test(`${model.id} ${model.name || ''}`.replace(/\s+/g, '-'));
}

/**
 * Keep only models that belong to the three supported vendors, are currently
 * available, support their vendor-native protocol, and can be pinned to the
 * vendor's own upstream. Pinning avoids silently measuring another host's
 * caching implementation under a DeepSeek/Claude/Gemini model name.
 */
function normalizeCatalog(payload) {
  const raw = Array.isArray(payload?.data) ? payload.data : [];
  const out = [];

  for (const model of raw) {
    const vendor = VENDORS[model.owned_by];
    if (!vendor || model.available !== true) continue;
    if (!isTextChatModel(model)) continue;

    const protocols = Array.isArray(model.protocols) ? model.protocols : [];
    const native = protocols.find(
      (p) => p.id === vendor.protocol && p.native === true,
    );
    if (!native) continue;

    const providers = Array.isArray(model.providers) ? model.providers : [];
    const direct = providers.find(
      (p) => p.provider === vendor.provider || p.tag === vendor.provider,
    );
    if (!direct) continue;

    const providerSlug = direct.tag || direct.provider;
    out.push({
      key: model.id,
      vendor: vendor.key,
      vendorLabel: vendor.label,
      protocol: vendor.protocol,
      provider: direct.provider,
      providerSlug,
      pinnedModel: `${providerSlug}:${model.id}`,
      name: model.name || model.id,
      id: model.id,
      description: String(model.description || '').slice(0, 240),
      contextLength: model.context_length || null,
      inputPrice: priceScore(model),
    });
  }

  // Within a vendor, cheaper entries first. This only affects the picker order,
  // not the order of tools or prompt sections sent to a provider.
  out.sort((a, b) => {
    if (a.vendor !== b.vendor) return a.vendor.localeCompare(b.vendor);
    return a.inputPrice - b.inputPrice || a.id.localeCompare(b.id);
  });
  return out;
}

function chooseDefaultModel(models, currentKey) {
  if (!models.length) return null;
  if (currentKey && models.some((m) => m.key === currentKey)) return currentKey;
  for (const preferred of PREFERRED_MODELS) {
    if (models.some((m) => m.key === preferred)) return preferred;
  }
  return models[0].key;
}

async function fetchModelCatalog(apiKey, options = {}) {
  if (!apiKey) throw new Error('尚未设置 OhMyGPT 密钥');
  const fetchImpl = options.fetchImpl || fetch;
  const baseUrl = options.baseUrl || OHMYGPT_BASE_URL;
  let response;
  try {
    response = await fetchImpl(`${baseUrl}/v1/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(options.timeoutMs || 30000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new Error('获取模型目录超时');
    throw new Error('无法连接 OhMyGPT，请检查网络后重试');
  }
  if (!response.ok) {
    let detail = '';
    try {
      const data = await response.json();
      detail = data?.error?.message || '';
    } catch {}
    if (response.status === 401 || response.status === 403) {
      throw new Error('OhMyGPT 密钥无效或没有权限');
    }
    throw new Error(detail || `获取模型目录失败（HTTP ${response.status}）`);
  }
  const payload = await response.json();
  return normalizeCatalog(payload);
}

module.exports = {
  normalizeCatalog,
  chooseDefaultModel,
  fetchModelCatalog,
  priceScore,
  isTextChatModel,
};
