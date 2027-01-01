const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCatalog, chooseDefaultModel } = require('../src/main/providers/catalog');
const { sendNative } = require('../src/main/providers');

function fakeCatalog() {
  const protocol = (id, native = false) => ({ id, native });
  return {
    data: [
      {
        id: 'deepseek/deepseek-v4.1-flash-1214',
        name: 'DeepSeek V4.1 Flash',
        owned_by: 'deepseek',
        available: true,
        protocols: [protocol('openai-completions', true)],
        providers: [{ provider: 'deepseek', tag: 'deepseek' }, { provider: 'alibaba', tag: 'alibaba/global' }],
        pricing: { mode: 'rules', rules: [{ kind: 'text.input', price_credits: 13125 }] },
      },
      {
        id: 'deepseek/deepseek-v4-flash-0731',
        name: 'Alibaba-hosted DeepSeek',
        owned_by: 'deepseek',
        available: true,
        protocols: [protocol('openai-completions', true)],
        providers: [{ provider: 'alibaba', tag: 'alibaba/global' }],
      },
      {
        id: 'anthropic/claude-haiku-4-5',
        name: 'Claude Haiku 4.5',
        owned_by: 'anthropic',
        available: true,
        protocols: [protocol('anthropic-messages', true)],
        providers: [{ provider: 'anthropic', tag: 'anthropic' }],
      },
      {
        id: 'google/gemini-2.5-flash-lite',
        name: 'Gemini 2.5 Flash-Lite',
        owned_by: 'google',
        available: true,
        protocols: [protocol('google-generative-ai', true)],
        providers: [{ provider: 'google', tag: 'google' }],
      },
      {
        id: 'google/gemini-3.8-flash-tts',
        name: 'Gemini 3.8 Flash TTS',
        owned_by: 'google',
        available: true,
        protocols: [protocol('google-generative-ai', true)],
        providers: [{ provider: 'google', tag: 'google' }],
        modalities: { input: ['text'], output: ['audio'] },
      },
      {
        id: 'openai/not-supported',
        owned_by: 'openai',
        available: true,
        protocols: [protocol('openai-completions', true)],
        providers: [{ provider: 'openai', tag: 'openai' }],
      },
    ].map((m) => ({ ...m, modalities: m.modalities || { input: ['text'], output: ['text'] } })),
  };
}

function fakeFetch(payload, headers = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json', 'x-cost-credits': '42', ...headers },
    });
  };
  return { calls, fetchImpl };
}

test('catalog keeps only first-party native models and pins provider', () => {
  const models = normalizeCatalog(fakeCatalog());
  assert.equal(models.length, 3);
  const byKey = Object.fromEntries(models.map((m) => [m.key, m]));
  assert.equal(byKey['deepseek/deepseek-v4.1-flash-1214'].pinnedModel, 'deepseek:deepseek/deepseek-v4.1-flash-1214');
  assert.equal(byKey['deepseek/deepseek-v4-flash-0731'], undefined);
  assert.equal(byKey['anthropic/claude-haiku-4-5'].pinnedModel, 'anthropic:anthropic/claude-haiku-4-5');
  assert.equal(byKey['google/gemini-2.5-flash-lite'].pinnedModel, 'google:google/gemini-2.5-flash-lite');
  assert.equal(chooseDefaultModel(models, null), 'deepseek/deepseek-v4.1-flash-1214');
  assert.equal(chooseDefaultModel(models, 'google/gemini-2.5-flash-lite'), 'google/gemini-2.5-flash-lite');
});

test('DeepSeek adapter uses pinned vendor, disables thinking and replays history', async () => {
  const { calls, fetchImpl } = fakeFetch({
    id: 'chatcmpl-1',
    model: 'deepseek:deepseek/deepseek-v4.1-flash-1214',
    choices: [{ message: { role: 'assistant', content: '你好' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: 3, total_tokens: 103, prompt_cache_hit_tokens: 64, prompt_cache_miss_tokens: 36 },
  });
  const model = normalizeCatalog(fakeCatalog()).find((m) => m.vendor === 'deepseek');
  const result = await sendNative({
    vendor: 'deepseek', apiKey: 'test-key', model, state: {}, userText: '嗨', options: { fetchImpl },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.ohmygpt.com/v1/chat/completions');
  assert.equal(calls[0].body.model, 'deepseek:deepseek/deepseek-v4.1-flash-1214');
  assert.equal(calls[0].body.thinking.type, 'disabled');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer test-key');
  assert.equal(result.assistantText, '你好');
  assert.equal(result.usage.cacheReadTokens, 64);
  assert.equal(result.usage.inputTokens, 100);
  assert.equal(result.costCredits, 42);
  assert.deepEqual(result.state.messages.map((m) => m.role), ['user', 'assistant']);

  const second = await sendNative({
    vendor: 'deepseek', apiKey: 'test-key', model, state: result.state, userText: '再说一次', options: { fetchImpl },
  });
  assert.deepEqual(calls[1].body.messages.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  assert.equal(calls[1].body.messages[1].content, '嗨');
  assert.equal(calls[1].body.messages[2].content, '你好');
  assert.equal(second.state.messages.length, 4);
});

test('Claude adapter sets native cache breakpoint and totals all input tokens', async () => {
  const { calls, fetchImpl } = fakeFetch({
    id: 'msg_1',
    model: 'anthropic:anthropic/claude-haiku-4-5',
    content: [{ type: 'text', text: '你好' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 3, cache_creation_input_tokens: 100, cache_read_input_tokens: 0, output_tokens: 4 },
  });
  const model = normalizeCatalog(fakeCatalog()).find((m) => m.vendor === 'anthropic');
  const result = await sendNative({
    vendor: 'anthropic', apiKey: 'test-key', model, state: {}, userText: '嗨', options: { fetchImpl },
  });
  const body = calls[0].body;
  assert.equal(calls[0].url, 'https://api.ohmygpt.com/v1/messages');
  assert.equal(calls[0].init.headers['x-api-key'], 'test-key');
  assert.equal(calls[0].init.headers['anthropic-version'], '2023-06-01');
  assert.equal(body.tools, undefined);
  assert.deepEqual(body.messages[0].content[0].cache_control, { type: 'ephemeral' });
  assert.equal(result.usage.inputTokens, 103);
  assert.equal(result.usage.cacheWriteTokens, 100);
  assert.equal(result.usage.cacheReadTokens, 0);
  assert.equal(result.assistantText, '你好');
  assert.equal(result.state.messages.length, 2);
  assert.equal('cache_control' in result.state.messages[0].content[0], false);

  // Simulate a history persisted by an older build that stored the marker.
  result.state.messages[0].content[0].cache_control = { type: 'ephemeral' };
  const second = await sendNative({
    vendor: 'anthropic', apiKey: 'test-key', model, state: result.state, userText: '再说一次', options: { fetchImpl },
  });
  const replay = calls[1].body.messages;
  assert.equal(replay.length, 3);
  assert.equal('cache_control' in replay[0].content[0], false);
  assert.deepEqual(replay[2].content[0].cache_control, { type: 'ephemeral' });
  assert.equal(JSON.stringify(replay).split('cache_control').length - 1, 1);
  assert.equal(JSON.stringify(second.state.messages).includes('cache_control'), false);
});

test('Gemini adapter uses native generateContent and replays opaque content parts', async () => {
  const { calls, fetchImpl } = fakeFetch({
    responseId: 'resp_1',
    modelVersion: 'google:google/gemini-2.5-flash-lite',
    candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: '你好', thoughtSignature: 'opaque-sig' }] } }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 2, cachedContentTokenCount: 50, totalTokenCount: 102 },
  });
  const model = normalizeCatalog(fakeCatalog()).find((m) => m.vendor === 'google');
  const result = await sendNative({
    vendor: 'google', apiKey: 'test-key', model, state: {}, userText: '嗨', options: { fetchImpl },
  });
  const body = calls[0].body;
  assert.equal(calls[0].url, 'https://api.ohmygpt.com/v1/models/google:google/gemini-2.5-flash-lite:generateContent');
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'test-key');
  assert.deepEqual(body.contents[0], { role: 'user', parts: [{ text: '嗨' }] });
  assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  assert.equal(result.usage.cacheReadTokens, 50);
  assert.equal(result.usage.inputTokens, 100);
  assert.equal(result.assistantText, '你好');
  assert.deepEqual(result.state.contents[1].parts[0], { text: '你好', thoughtSignature: 'opaque-sig' });

  const second = await sendNative({
    vendor: 'google', apiKey: 'test-key', model, state: result.state, userText: '再说一次', options: { fetchImpl },
  });
  assert.equal(calls[1].body.contents.length, 3);
  assert.deepEqual(calls[1].body.contents[1], result.state.contents[1]);
  assert.deepEqual(calls[1].body.systemInstruction, body.systemInstruction);
  assert.deepEqual(calls[1].body.generationConfig, body.generationConfig);
  assert.equal(second.state.contents.length, 4);
});
