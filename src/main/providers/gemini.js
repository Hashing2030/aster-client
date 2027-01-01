const { SYSTEM_PROMPT } = require('../constants');
const { postJson, postSse, ProviderError } = require('./http');
const { normalizeGeminiUsage } = require('./usage');

function generationConfigFor(model, thinking) {
  const config = { maxOutputTokens: 4096 };
  if (model.id === 'google/gemini-2.5-flash-lite') {
    // This model disables thinking by default; enable a bounded budget only
    // for conversations that captured thinking=true at creation.
    config.thinkingConfig = thinking
      ? { thinkingBudget: 1024, includeThoughts: true }
      : { thinkingBudget: 0 };
  } else if (thinking) {
    config.thinkingConfig = { includeThoughts: true };
  }
  return config;
}

function reasoningFromParts(parts) {
  return parts
    .filter((part) => part?.thought === true && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n');
}

function answerFromParts(parts) {
  return parts
    .filter((part) => part?.thought !== true && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

/**
 * Gemini native generateContent adapter. Cache reuse is implicit. The model's
 * returned content parts (including thought/signature metadata, if any) are
 * persisted as opaque values and replayed unchanged.
 */
async function sendGemini({ apiKey, model, state = {}, userText, options = {} }) {
  const prior = Array.isArray(state.contents) ? state.contents : [];
  const userContent = { role: 'user', parts: [{ text: userText }] };
  const contents = [...prior, userContent];
  const thinking = Boolean(options.thinking);
  const generationConfig = generationConfigFor(model, thinking);
  const bodyBase = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents,
    generationConfig,
  };

  if (options.stream) {
    let thoughtText = '';
    let answerText = '';
    let thoughtSignature = '';
    let answerSignature = '';
    let usageMetadata = {};
    let finishReason = null;
    let responseId = null;
    let responseModel = model.pinnedModel;
    const onDelta = options.onDelta;
    const { costCredits } = await postSse(
      `/v1/models/${model.pinnedModel}:streamGenerateContent?alt=sse`,
      bodyBase,
      { 'x-goog-api-key': apiKey },
      {
        ...options,
        provider: 'google',
        onEvent: async ({ payload }) => {
          if (payload?.error) {
            throw new ProviderError(payload.error.message || 'Gemini 流式请求失败', { provider: 'google' });
          }
          if (payload.responseId) responseId = payload.responseId;
          if (payload.modelVersion) responseModel = payload.modelVersion;
          if (payload.usageMetadata) usageMetadata = payload.usageMetadata;
          const candidate = payload.candidates?.[0];
          if (!candidate) return;
          if (candidate.finishReason) finishReason = candidate.finishReason;
          for (const part of candidate.content?.parts || []) {
            if (part.thought === true && typeof part.text === 'string') {
              thoughtText += part.text;
              if (part.thoughtSignature) thoughtSignature = part.thoughtSignature;
              if (part.text) await onDelta?.({ type: 'reasoning', text: part.text });
            } else if (typeof part.text === 'string') {
              answerText += part.text;
              if (part.thoughtSignature) answerSignature = part.thoughtSignature;
              if (part.text) await onDelta?.({ type: 'text', text: part.text });
            }
          }
        },
      },
    );
    if (!answerText) throw new ProviderError('Gemini 没有返回可显示的文本', { provider: 'google' });
    const parts = [];
    if (thoughtText) {
      const thoughtPart = { text: thoughtText, thought: true };
      if (thoughtSignature) thoughtPart.thoughtSignature = thoughtSignature;
      parts.push(thoughtPart);
    }
    if (answerText) {
      const answerPart = { text: answerText };
      if (answerSignature) answerPart.thoughtSignature = answerSignature;
      parts.push(answerPart);
    }
    return {
      state: {
        ...state,
        contents: [...contents, { role: 'model', parts }],
      },
      assistantText: answerText,
      reasoningText: thoughtText,
      usage: normalizeGeminiUsage(usageMetadata),
      costCredits,
      meta: { responseId, responseModel, stopReason: finishReason },
    };
  }

  const { payload, costCredits } = await postJson(
    `/v1/models/${model.pinnedModel}:generateContent`,
    bodyBase,
    { 'x-goog-api-key': apiKey },
    { ...options, provider: 'google' },
  );
  const candidate = payload.candidates?.[0];
  const content = candidate?.content;
  if (!content || !Array.isArray(content.parts)) {
    const reason = payload.promptFeedback?.blockReason || candidate?.finishReason;
    throw new ProviderError(
      reason ? `Gemini 没有返回内容（${reason}）` : 'Gemini 返回了无法识别的内容',
      { provider: 'google' },
    );
  }
  const parts = content.parts;
  const text = answerFromParts(parts);
  if (!text) throw new ProviderError('Gemini 没有返回可显示的文本', { provider: 'google' });
  return {
    state: { ...state, contents: [...contents, { role: 'model', parts }] },
    assistantText: text,
    reasoningText: reasoningFromParts(parts),
    usage: normalizeGeminiUsage(payload.usageMetadata),
    costCredits,
    meta: {
      responseId: payload.responseId || null,
      responseModel: payload.modelVersion || model.pinnedModel,
      stopReason: candidate?.finishReason || null,
    },
  };
}

module.exports = { sendGemini };
