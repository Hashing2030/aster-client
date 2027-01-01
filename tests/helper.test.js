const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePlan, helperText } = require('../src/main/helper');

test('DeepSeek helper accepts only structured allowed-tool plans', () => {
  const plan = parsePlan('```json\n{"taskType":"inspect_files","selectedTools":["read","rm","bash","read"],"approach":"读取文件并总结","tailDistill":"已读取目标文件"}\n```');
  assert.deepEqual(plan, {
    taskType: 'inspect_files',
    selectedTools: ['read', 'bash'],
    approach: '读取文件并总结',
    tailDistill: '已读取目标文件',
  });
  assert.throws(() => parsePlan('not json'));
  assert.equal(parsePlan('{"taskType":"evil","selectedTools":["delete_all"],"approach":"直接执行"}').taskType, 'other');
});

test('helper plan is appended to the current user turn, never as a system rewrite', () => {
  const original = '请读取 README.md';
  const plan = { taskType: 'inspect_files', selectedTools: ['read'], approach: '读取并总结', tailDistill: '' };
  const text = helperText(original, plan);
  assert.equal(text.startsWith(`${original}\n\n— — —\n`), true);
  assert.equal(text.includes('不是用户原话'), true);
  assert.equal(text.includes(JSON.stringify(plan)), true);
});
