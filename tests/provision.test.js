const test = require('node:test');
const assert = require('node:assert/strict');
const { desiredHomePatch } = require('../src/main/dsh/provision');
const { dshRouteForModel } = require('../src/main/dsh/routes');

test('DSH home patch routes every catalog vendor model, not a three-model whitelist', () => {
  const models = [
    { key: 'deepseek/a', vendor: 'deepseek', pinnedModel: 'deepseek:deepseek/a', name: 'A', contextLength: 1000 },
    { key: 'deepseek/b', vendor: 'deepseek', pinnedModel: 'deepseek:deepseek/b', name: 'B', contextLength: 2000 },
    { key: 'anthropic/c', vendor: 'anthropic', pinnedModel: 'anthropic:anthropic/c', name: 'C', contextLength: 3000 },
    { key: 'google/d', vendor: 'google', pinnedModel: 'google:google/d', name: 'D', contextLength: 4000 },
  ];
  const patch = desiredHomePatch(models);
  const providers = patch.find((row) => row.id === 'llm-pi-ai').config.providers;
  assert.deepEqual(providers['aster-deepseek'].models.map((m) => m.id), ['deepseek:deepseek/a', 'deepseek:deepseek/b']);
  assert.equal(providers['aster-anthropic'].models[0].id, 'anthropic:anthropic/c');
  assert.equal(providers['aster-google'].models[0].contextWindow, 4000);
  assert.equal(providers['aster-deepseek'].models.length + providers['aster-anthropic'].models.length + providers['aster-google'].models.length, 4);
  assert.equal(providers['aster-anthropic'].baseURL, 'https://api.ohmygpt.com');
  assert.equal(providers['aster-google'].baseURL, 'https://api.ohmygpt.com/v1');
});

test('DSH home patch falls back to three defaults when no catalog is supplied', () => {
  const providers = desiredHomePatch().find((row) => row.id === 'llm-pi-ai').config.providers;
  assert.equal(providers['aster-deepseek'].models.length, 1);
  assert.equal(providers['aster-anthropic'].models.length, 1);
  assert.equal(providers['aster-google'].models.length, 1);
});

test('DSH route mapping accepts any DeepSeek/Claude/Gemini catalog model', () => {
  assert.deepEqual(dshRouteForModel({ vendor: 'google', pinnedModel: 'google:google/gemini-3.1-flash-lite' }), {
    provider: 'aster-google',
    model: 'google:google/gemini-3.1-flash-lite',
  });
  assert.equal(dshRouteForModel({ vendor: 'anthropic', pinnedModel: 'anthropic:anthropic/claude-sonnet-5' }).provider, 'aster-anthropic');
  assert.equal(dshRouteForModel({ vendor: 'deepseek', pinnedModel: 'deepseek:deepseek/deepseek-v4-pro-0813' }).provider, 'aster-deepseek');
  assert.equal(dshRouteForModel({ vendor: 'other', pinnedModel: 'x' }), null);
});
