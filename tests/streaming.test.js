const test = require('node:test');
const assert = require('node:assert/strict');
const { sendDeepSeek } = require('../src/main/providers/deepseek');
const { sendAnthropic } = require('../src/main/providers/anthropic');
const { sendGemini } = require('../src/main/providers/gemini');

function sse(...events) {
  return events.map((e) => (typeof e === 'string' ? e : `data: ${JSON.stringify(e)}`)).join('\n\n') + '\n\n';
}

function sseFetch(text) {
  return async () => new Response(text, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

test('DeepSeek stream emits reasoning then text and preserves append-only history', async () => {
  const deltas = [];
  const stream = sse(
    { id: 'ds1', model: 'deepseek:deepseek/deepseek-v4.1-flash-1214', choices: [{ delta: { role: 'assistant', reasoning_content: '想' } }] },
    { choices: [{ delta: { reasoning_content: '一想' } }] },
    { choices: [{ delta: { content: '4' } }] },
    ': x-cost-credits: 7',
    { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } },
    'data: [DONE]',
  );
  const result = await sendDeepSeek({
    apiKey: 'k',
    model: { pinnedModel: 'deepseek:deepseek/deepseek-v4.1-flash-1214' },
    state: {},
    userText: '2+2?',
    options: { stream: true, thinking: true, onDelta: (d) => deltas.push(d), fetchImpl: sseFetch(stream) },
  });
  assert.equal(result.assistantText, '4');
  assert.equal(result.reasoningText, '想一想');
  assert.equal(result.costCredits, 7);
  assert.equal(result.usage.outputTokens, 4);
  assert.deepEqual(deltas, [
    { type: 'reasoning', text: '想' },
    { type: 'reasoning', text: '一想' },
    { type: 'text', text: '4' },
  ]);
  assert.equal(result.state.messages[1].reasoning_content, '想一想');
});

test('Claude stream rebuilds thinking block with signature before text', async () => {
  const deltas = [];
  const blocks = [
    'event: message_start',
    'data: {"type":"message_start","message":{"id":"m1","model":"anthropic:anthropic/claude-haiku-4-5","usage":{"input_tokens":20,"output_tokens":1}}}',
    'event: content_block_start',
    'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}',
    'event: content_block_delta',
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"想一想"}}',
    'event: content_block_delta',
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"signed"}}',
    'event: content_block_start',
    'data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}',
    'event: content_block_delta',
    'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"4"}}',
    'event: message_delta',
    'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"input_tokens":20,"output_tokens":8}}',
    ': x-cost-credits: 9',
    'event: message_stop',
    'data: {"type":"message_stop"}',
  ].join('\n\n') + '\n\n';
  const result = await sendAnthropic({
    apiKey: 'k',
    model: { pinnedModel: 'anthropic:anthropic/claude-haiku-4-5' },
    state: {},
    userText: '2+2?',
    options: { stream: true, thinking: true, onDelta: (d) => deltas.push(d), fetchImpl: sseFetch(blocks) },
  });
  assert.equal(result.assistantText, '4');
  assert.equal(result.reasoningText, '想一想');
  assert.equal(result.costCredits, 9);
  assert.deepEqual(result.state.messages[1].content, [
    { type: 'thinking', thinking: '想一想', signature: 'signed' },
    { type: 'text', text: '4' },
  ]);
  assert.equal('cache_control' in result.state.messages[0].content[0], false);
  assert.deepEqual(deltas, [{ type: 'reasoning', text: '想一想' }, { type: 'text', text: '4' }]);
});

test('Gemini stream separates thought parts from answer and replays them', async () => {
  const deltas = [];
  const stream = sse(
    { candidates: [{ content: { role: 'model', parts: [{ text: '想一想', thought: true }] } }], usageMetadata: { promptTokenCount: 15 } },
    { candidates: [{ content: { role: 'model', parts: [{ text: '4' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 1, thoughtsTokenCount: 3, totalTokenCount: 19 }, responseId: 'g1', modelVersion: 'google:google/gemini-2.5-flash-lite' },
    ': x-cost-credits: 5',
  );
  const result = await sendGemini({
    apiKey: 'k',
    model: { id: 'google/gemini-2.5-flash-lite', pinnedModel: 'google:google/gemini-2.5-flash-lite' },
    state: {},
    userText: '2+2?',
    options: { stream: true, thinking: true, onDelta: (d) => deltas.push(d), fetchImpl: sseFetch(stream) },
  });
  assert.equal(result.assistantText, '4');
  assert.equal(result.reasoningText, '想一想');
  assert.equal(result.costCredits, 5);
  assert.equal(result.usage.outputTokens, 4); // candidates 1 + thoughts 3
  assert.deepEqual(result.state.contents[1].parts, [
    { text: '想一想', thought: true },
    { text: '4' },
  ]);
  assert.deepEqual(deltas, [{ type: 'reasoning', text: '想一想' }, { type: 'text', text: '4' }]);
});
