const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pruneToolArchives } = require('../src/main/dsh/archives');

test('tool-result archives are bounded by newest count and age', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-archives-test-'));
  const now = Date.now();
  for (const [name, age] of [['new.json', 0], ['old.json', 10 * 24 * 3600 * 1000], ['mid.json', 2 * 24 * 3600 * 1000]]) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, '{}');
    const time = new Date(now - age);
    fs.utimesSync(file, time, time);
  }
  const result = pruneToolArchives(dir, { maxFiles: 1, maxAgeMs: 7 * 24 * 3600 * 1000, now });
  assert.deepEqual(result, { removed: 2, kept: 1 });
  assert.deepEqual(fs.readdirSync(dir), ['new.json']);
  fs.rmSync(dir, { recursive: true, force: true });
});
