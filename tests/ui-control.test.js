const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createUiControlServer } = require('../src/main/uiControl');

const execFileAsync = promisify(execFile);
const CLI = path.join(__dirname, '..', 'scripts', 'ui-cli.cjs');

test('ui CLI reads semantic tree/state and invokes actions through the private socket', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ui-control-'));
  const socketPath = path.join(dir, 'control.sock');
  const server = createUiControlServer({
    socketPath,
    evaluate: async (expression) => {
      if (expression === 'window.__ASTER_UI__.getTree()') return { root: { aiId: 'app', children: [] } };
      if (expression === 'window.__ASTER_UI__.getState()') return { view: 'welcome', busy: false };
      if (expression.startsWith('window.__ASTER_UI__.invoke(')) return { expression };
      throw new Error(`unexpected expression: ${expression}`);
    },
  });
  try {
    await server.start();
    const env = { ...process.env, ASTER_UI_SOCKET: socketPath };
    const tree = JSON.parse((await execFileAsync(process.execPath, [CLI, 'tree'], { env })).stdout);
    assert.deepEqual(tree, { root: { aiId: 'app', children: [] } });
    const state = JSON.parse((await execFileAsync(process.execPath, [CLI, 'state'], { env })).stdout);
    assert.deepEqual(state, { view: 'welcome', busy: false });
    const invoked = JSON.parse(
      (await execFileAsync(process.execPath, [CLI, 'invoke', 'newChat', '{"x":1}'], { env })).stdout,
    );
    assert.equal(invoked.expression, 'window.__ASTER_UI__.invoke("newChat", {"x":1})');
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
