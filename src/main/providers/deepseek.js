const { SYSTEM_PROMPT } = require('../constants');
const { postJson, postSse, ProviderError } = require('./http');
const { normalizeDeepSeekUsage } = require('./usage');

function storedAssistant(message) {
  const assistant = { role: 'assistant', content: message.content || '' };
  if (typeof message.reasoning_content === 'string' && message.reasoning_content) {
    assistant.reasoning_content = message.reasoning_content;
  }
  return assistant;
}

/**
 * DeepSeek native Chat Completions adapter. Context caching is automatic on
 * disk: there is no client cache marker. The exact serialized request prefix
 * is preserved by keeping messages append-only. Thinking is enabled per
 * conversation; reasoning_content is displayed and replayed when present.
 */
async function sendDeepSeek({ apiKey, model, state = {}, userText, options = {} }) {
  const prior = Array.isArray(state.messages) ? state.messages : [];
  const requestMessages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...prior,
    { role: 'user', content: userText },
  ];
  const thinking = Boolean(options.thinking);
  const stream = Boolean(options.stream);
  const onDelta = options.onDelta;

  if (stream) {
    const body = {
      model: model.pinnedModel,
      messages: requestMessages,
      max_tokens: 4096,
      thinking: { type: thinking ? 'enabled' : 'disabled' },
      stream: true,
      stream_options: { include_usage: true },
    };
    if (thinking) body.reasoning_effort = 'low';
    let text = '';
    let reasoning = '';
    let finishReason = null;
    let rawUsage = null;
    let responseId = null;
    let responseModel = model.pinnedModel;
    const { costCredits } = await postSse(
      '/v1/chat/completions',
      body,
      { Authorization: `Bearer ${apiKey}` },
      {
        ...options,
        provider: 'deepseek',
        onEvent: async ({ payload }) => {
          if (payload?.error) {
            throw new ProviderError(payload.error.message || 'DeepSeek 流式请求失败', {
              provider: 'deepseek',
            });
          }
          if (payload.id) responseId = payload.id;
          if (payload.model) responseModel = payload.model;
          if (payload.usage) rawUsage = payload.usage;
          const choice = payload.choices?.[0];
          if (!choice) return;
          if (choice.finish_reason) finishReason = choice.finish_reason;
          const delta = choice.delta || {};
          if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
            reasoning += delta.reasoning_content;
            await onDelta?.({ type: 'reasoning', text: delta.reasoning_content });
          }
          if (typeof delta.content === 'string' && delta.content) {
            text += delta.content;
            await onDelta?.({ type: 'text', text: delta.content });
          }
        },
      },
    );
    if (!text) throw new ProviderError('DeepSeek 没有返回可显示的文本', { provider: 'deepseek' });
    const assistantMessage = { role: 'assistant', content: text };
    if (reasoning) assistantMessage.reasoning_content = reasoning;
    return {
      state: {
        ...state,
        messages: [...prior, { role: 'user', content: userText }, assistantMessage],
      },
      assistantText: text,
      reasoningText: reasoning,
      usage: normalizeDeepSeekUsage(rawUsage || {}),
      costCredits,
      meta: { responseId, responseModel, finishReason },
    };
  }

  const body = {
    model: model.pinnedModel,
    messages: requestMessages,
    max_tokens: 4096,
    thinking: { type: thinking ? 'enabled' : 'disabled' },
    stream: false,
  };
  if (thinking) body.reasoning_effort = 'low';
  const { payload, costCredits } = await postJson(
    '/v1/chat/completions',
    body,
    { Authorization: `Bearer ${apiKey}` },
    { ...options, provider: 'deepseek' },
  );
  const message = payload.choices?.[0]?.message;
  if (!message) throw new ProviderError('DeepSeek 返回了无法识别的内容', { provider: 'deepseek' });
  const text = typeof message.content === 'string' ? message.content : '';
  if (!text) throw new ProviderError('DeepSeek 没有返回可显示的文本', { provider: 'deepseek' });
  const reasoning = typeof message.reasoning_content === 'string' ? message.reasoning_content : '';
  const assistantMessage = storedAssistant(message);
  return {
    state: { ...state, messages: [...prior, { role: 'user', content: userText }, assistantMessage] },
    assistantText: text,
    reasoningText: reasoning,
    usage: normalizeDeepSeekUsage(payload.usage),
    costCredits,
    meta: {
      responseId: payload.id || null,
      responseModel: payload.model || model.pinnedModel,
      finishReason: payload.choices?.[0]?.finish_reason || null,
    },
  };
}

module.exports = { sendDeepSeek };
