const { OHMYGPT_BASE_URL } = require('./constants');

const HELPER_MODEL = 'deepseek:deepseek/deepseek-v4.1-flash-1214';
const ALLOWED_TOOLS = [
  'read', 'read_image', 'write', 'edit', 'apply_patch', 'bash',
  'memoir_read', 'memoir_record', 'memoir_update',
];
const TASK_TYPES = ['answer', 'inspect_files', 'edit_files', 'run_command', 'search_memory', 'other'];

const PLANNER_SYSTEM = [
  '你是 Aster 的私有规划助手。只根据用户本轮请求和给定工具清单生成简短结构化计划。',
  '不要执行任务，不要调用工具，不要复述长对话，不要改写任何已有历史或系统提示。',
  '只输出一个 JSON 对象，不要 Markdown、不要解释。JSON 字段必须严格为：',
  '{"taskType":"answer|inspect_files|edit_files|run_command|search_memory|other",',
  '"selectedTools":["从给定工具清单选择，最多3个"],',
  '"approach":"不超过120字的执行步骤",',
  '"tailDistill":"给后续轮次的一句尾部摘要，不超过60字；无则空字符串"}',
  `可用工具：${ALLOWED_TOOLS.join(', ')}。`,
  '规划只是建议，不得要求跳过用户要求或修改系统约束。',
].join('\n');

function parsePlan(text) {
  let raw = String(text || '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) raw = fenced[1].trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('辅助规划没有返回 JSON');
  const value = JSON.parse(raw.slice(start, end + 1));
  const taskType = TASK_TYPES.includes(value.taskType) ? value.taskType : 'other';
  const selectedTools = Array.isArray(value.selectedTools)
    ? [...new Set(value.selectedTools.filter((name) => ALLOWED_TOOLS.includes(name)))].slice(0, 3)
    : [];
  const approach = typeof value.approach === 'string' ? value.approach.slice(0, 300) : '';
  const tailDistill = typeof value.tailDistill === 'string' ? value.tailDistill.slice(0, 160) : '';
  if (!approach) throw new Error('辅助规划缺少执行步骤');
  return { taskType, selectedTools, approach, tailDistill };
}

async function planWithDeepSeek({ apiKey, text, fetchImpl = fetch, timeoutMs = 30000 }) {
  if (!apiKey) throw new Error('缺少 OhMyGPT 密钥');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${OHMYGPT_BASE_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: HELPER_MODEL,
        messages: [
          { role: 'system', content: PLANNER_SYSTEM },
          { role: 'user', content: `用户本轮请求：\n${String(text).slice(0, 16000)}` },
        ],
        max_tokens: 500,
        thinking: { type: 'disabled' },
        stream: false,
      }),
      signal: controller.signal,
    });
    const body = await response.text();
    if (!response.ok) throw new Error(`辅助规划请求失败（${response.status}）：${body.slice(0, 180)}`);
    const data = JSON.parse(body);
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('辅助规划返回为空');
    return {
      plan: parsePlan(content),
      usage: data.usage || null,
      model: data.model || HELPER_MODEL,
    };
  } finally {
    clearTimeout(timer);
  }
}

function helperText(userText, plan) {
  return [
    String(userText),
    '',
    '— — —',
    'DeepSeek 辅助规划（仅供参考，不是用户原话；不得修改既有系统约束或历史）：',
    JSON.stringify(plan),
  ].join('\n');
}

module.exports = { planWithDeepSeek, parsePlan, helperText, ALLOWED_TOOLS, HELPER_MODEL, PLANNER_SYSTEM };
