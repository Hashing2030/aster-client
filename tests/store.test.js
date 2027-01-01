const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SettingsStore } = require('../src/main/settings');
const { SessionStore, titleFromText } = require('../src/main/sessions');

const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(Buffer.from(value, 'utf8').toString('base64'), 'utf8'),
  decryptString: (buffer) => Buffer.from(buffer.toString('utf8'), 'base64').toString('utf8'),
};

test('settings keep the key out of public data and encrypt at rest', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-settings-'));
  const store = new SettingsStore({ dir, safeStorage: fakeSafeStorage, env: {} });
  assert.equal(store.hasKey(), false);
  store.update({ displayName: '海生', sidebarCollapsed: true, selectedModelKey: 'x' });
  store.setApiKey('sk-test-value');
  const publicSettings = store.getPublicSettings();
  assert.equal(publicSettings.hasKey, true);
  assert.equal(publicSettings.keySource, 'keychain');
  assert.equal(JSON.stringify(publicSettings).includes('sk-test-value'), false);
  assert.equal(store.getApiKey(), 'sk-test-value');
  assert.equal(fs.readFileSync(path.join(dir, 'credentials.bin'), 'utf8').includes('sk-test-value'), false);
  const reopened = new SettingsStore({ dir, safeStorage: fakeSafeStorage, env: {} });
  assert.equal(reopened.getApiKey(), 'sk-test-value');
  assert.equal(reopened.getPublicSettings().displayName, '海生');
});

test('env key overrides stored key and is reported as env source', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-settings-'));
  const store = new SettingsStore({ dir, safeStorage: fakeSafeStorage, env: { ASTER_API_KEY: 'from-env' } });
  assert.equal(store.getApiKey(), 'from-env');
  assert.equal(store.keySource(), 'env');
});

test('session commits a turn atomically and keeps native replay state isolated', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-sessions-'));
  const store = new SessionStore({ dir });
  const model = {
    key: 'deepseek/deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash', vendor: 'deepseek',
    vendorLabel: 'DeepSeek', protocol: 'openai-completions',
    pinnedModel: 'deepseek:deepseek/deepseek-v4.1-flash-1214',
  };
  const draft = store.createDraft({ model, workspace: '/tmp/project' });
  assert.equal(store.list().length, 0);
  const result = {
    state: { messages: [{ role: 'user', content: '你好' }, { role: 'assistant', content: '你好！' }] },
    assistantText: '你好！', meta: { responseId: 'r1' },
  };
  const usage = { inputTokens: 100, outputTokens: 2, cacheReadTokens: 64, cacheWriteTokens: 0, totalTokens: 102 };
  const saved = store.commitTurn(draft, { userText: '你好', result, usage, costCredits: 9 });
  assert.equal(saved.title, '你好');
  assert.equal(saved.messages.length, 2);
  assert.equal(saved.messages[1].content, '你好！');
  assert.deepEqual(saved.providerState, result.state);
  assert.equal(saved.totals.cacheReadTokens, 64);
  assert.equal(saved.totals.costCredits, 9);
  assert.equal(store.list()[0].messageCount, 2);

  const reopened = new SessionStore({ dir });
  const loaded = reopened.get(draft.id);
  assert.equal(loaded.messages[0].content, '你好');
  assert.equal(loaded.providerState.messages[1].content, '你好！');
  assert.equal(loaded.workspace, '/tmp/project');
  assert.equal(titleFromText('  a\n b  '), 'a b');
});

test('draft failure does not create a stored conversation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-sessions-'));
  const store = new SessionStore({ dir });
  const model = {
    key: 'x', name: 'X', vendor: 'deepseek', vendorLabel: 'DeepSeek',
    protocol: 'openai-completions', pinnedModel: 'deepseek:x',
  };
  store.createDraft({ model, workspace: null });
  assert.equal(store.list().length, 0);
});
