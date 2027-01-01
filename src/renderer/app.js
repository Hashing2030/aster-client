import { renderMarkdown } from './markdown.js';

const $ = (id) => document.getElementById(id);
const api = window.aster;

const els = {
  app: $('app'),
  sidebar: $('sidebar'),
  sidebarToggle: $('sidebarToggle'),
  navBack: $('navBack'),
  navForward: $('navForward'),
  newChatBtn: $('newChatBtn'),
  searchToggle: $('searchToggle'),
  searchPanel: $('searchPanel'),
  searchInput: $('searchInput'),
  pinnedSection: $('pinnedSection'),
  pinnedList: $('pinnedList'),
  recentSection: $('recentSection'),
  recentList: $('recentList'),
  recentEmpty: $('recentEmpty'),
  accountButton: $('accountButton'),
  accountAvatar: $('accountAvatar'),
  accountName: $('accountName'),
  accountStatus: $('accountStatus'),
  welcomeView: $('welcomeView'),
  greetingText: $('greetingText'),
  conversationView: $('conversationView'),
  messageScroller: $('messageScroller'),
  messageList: $('messageList'),
  composerRegion: $('composerRegion'),
  composerForm: $('composerForm'),
  promptInput: $('promptInput'),
  sendButton: $('sendButton'),
  composerHint: $('composerHint'),
  composerNotice: $('composerNotice'),
  workspaceButton: $('workspaceButton'),
  workspaceLabel: $('workspaceLabel'),
  modeButton: $('modeButton'),
  modeLabel: $('modeLabel'),
  modelButton: $('modelButton'),
  modelLabel: $('modelLabel'),
  modelVendorBadge: $('modelVendorBadge'),
  modelMenu: $('modelMenu'),
  modelScrim: $('modelScrim'),
  modelMenuClose: $('modelMenuClose'),
  modelMenuBody: $('modelMenuBody'),
  drawerScrim: $('drawerScrim'),
  settingsDrawer: $('settingsDrawer'),
  closeSettings: $('closeSettings'),
  keyForm: $('keyForm'),
  apiKeyInput: $('apiKeyInput'),
  saveKeyBtn: $('saveKeyBtn'),
  keyStatus: $('keyStatus'),
  displayNameInput: $('displayNameInput'),
  saveNameBtn: $('saveNameBtn'),
  dataPath: $('dataPath'),
  openDataButton: $('openDataButton'),
  toastRegion: $('toastRegion'),
  attachButton: $('attachButton'),
};

const state = {
  settings: {
    displayName: '朋友',
    sidebarCollapsed: false,
    selectedModelKey: null,
    lastWorkspace: null,
    chatMode: 'direct',
    helperEnabled: false,
    hasKey: false,
    keySource: null,
  },
  models: [],
  modelsStale: false,
  catalogError: null,
  conversations: [],
  currentConversation: null,
  view: 'welcome',
  pending: null,
  busy: false,
  historyStack: [null],
  historyIndex: 0,
  searchOpen: false,
  searchQuery: '',
  settingsOpen: false,
  groups: { pinned: true, recent: true },
  modelMenuOpen: false,
  modelMenuMode: 'recommended',
  modelMenuVendor: null,
  modelMenuQuery: '',
  keyBusy: false,
  userDataPath: '',
  lastError: null,
  uiListeners: new Set(),
};

const PIN_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.8 4.8 4.4 4.4-2.1 2.1.6 3.1-1.2 1.2-3.4-3.4-4.3 4.3M10.5 10.5l-4.3 4.3M8.8 6.2l4.4 4.4"></path></svg>`;
const PIN_FILLED_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.8 4.8 4.4 4.4-2.1 2.1.6 3.1-1.2 1.2-3.4-3.4-4.3 4.3M10.5 10.5l-4.3 4.3M8.8 6.2l4.4 4.4"></path><circle cx="8.1" cy="15.9" r="1.5" fill="currentColor" stroke="none"></circle></svg>`;
const CHECK_ICON = `<svg class="model-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.3 4.2L19 7"></path></svg>`;
const ARROW_ICON = `<svg class="model-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6.5 18.5 12 13 17.5"></path></svg>`;

const VENDOR_COPY = {
  deepseek: { mark: 'D', tag: '经济', description: '经济、响应快，适合日常问答' },
  anthropic: { mark: 'C', tag: '细致', description: '表达细致，适合写作和代码' },
  google: { mark: 'G', tag: '快速', description: '快速、长上下文，适合大量资料' },
};

const RECOMMENDED_KEYS = {
  deepseek: 'deepseek/deepseek-v4.1-flash-1214',
  anthropic: 'anthropic/claude-haiku-4-5',
  google: 'google/gemini-2.5-flash-lite',
};
const AGENT_VERIFIED_KEYS = new Set(Object.values(RECOMMENDED_KEYS));

const CACHE_POLICY_LABEL = {
  deepseek: 'DeepSeek 自动磁盘前缀缓存（固定 DeepSeek 自身上游，无手动断点）',
  anthropic: 'Claude 显式缓存断点（原生 cache_control，每轮只标记当前末尾）',
  google: 'Gemini 隐式前缀缓存（原生 generateContent，不保证命中）',
};

function currentModel() {
  return state.models.find((m) => m.key === state.settings.selectedModelKey) || null;
}

function formatNumber(n) {
  return new Intl.NumberFormat('zh-CN').format(Math.max(0, Math.round(Number(n) || 0)));
}

function shortPath(value) {
  if (!value) return '';
  const home = value.match(/^\/Users\/[^/]+/)?.[0];
  const shown = home && value.startsWith(home) ? `~${value.slice(home.length)}` : value;
  return shown;
}

function basename(value) {
  if (!value) return '';
  const trimmed = value.replace(/\/+$/, '');
  return trimmed.split('/').pop() || value;
}

function greetingForNow() {
  const name = state.settings.displayName || '朋友';
  const hour = new Date().getHours();
  if (hour < 5) return `夜深了，${name}`;
  if (hour < 9) return `早上好，${name}`;
  if (hour < 12) return `上午好，${name}`;
  if (hour < 14) return `中午好，${name}`;
  if (hour < 18) return `下午好，${name}`;
  if (hour < 23) return `晚上好，${name}`;
  return `夜深了，${name}`;
}

let greetingTimer = null;

function refreshGreetingForTime() {
  const next = greetingForNow();
  if (els.greetingText.textContent !== next) {
    els.greetingText.textContent = next;
    uiNotify();
  }
}

function startGreetingClock() {
  if (greetingTimer) return;
  // Re-check every 30 seconds so the phrase rotates at period boundaries even
  // when the window stays open overnight.
  greetingTimer = window.setInterval(refreshGreetingForTime, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshGreetingForTime();
  });
}

function toast(message, tone = 'normal', duration = 3600) {
  const node = document.createElement('div');
  node.className = `toast${tone === 'error' ? ' is-error' : ''}`;
  node.dataset.aiId = 'overlay.toast.item';
  node.textContent = message;
  els.toastRegion.appendChild(node);
  window.setTimeout(() => {
    node.classList.add('is-leaving');
    window.setTimeout(() => node.remove(), 200);
  }, duration);
}

function uiNotify() {
  state.uiListeners.forEach((listener) => {
    try {
      listener(window.__ASTER_UI__?.getState());
    } catch {}
  });
}

function pushHistory(id) {
  if (state.historyStack[state.historyIndex] === id) return;
  state.historyStack = state.historyStack.slice(0, state.historyIndex + 1);
  state.historyStack.push(id);
  state.historyIndex = state.historyStack.length - 1;
}

function updateSidebarChrome() {
  const collapsed = Boolean(state.settings.sidebarCollapsed);
  els.app.classList.toggle('sidebar-collapsed', collapsed);
  els.sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
  els.sidebarToggle.setAttribute('aria-label', collapsed ? '展开侧栏' : '收起侧栏');
  els.sidebarToggle.title = collapsed ? '展开侧栏' : '收起侧栏';
}

function updateGreeting() {
  els.greetingText.textContent = greetingForNow();
  els.accountName.textContent = state.settings.displayName || '朋友';
  els.accountAvatar.textContent = Array.from(state.settings.displayName || '朋友')[0] || '友';
  els.accountStatus.textContent = state.settings.hasKey
    ? state.modelsStale
      ? 'OhMyGPT · 离线目录'
      : 'OhMyGPT · 已连接'
    : '尚未连接';
  els.greetingText.dataset.aiId = 'main.welcome.greeting';
}

function renderSidebar() {
  const query = state.searchQuery.trim().toLowerCase();
  const matches = (c) =>
    !query ||
    c.title.toLowerCase().includes(query) ||
    c.modelName.toLowerCase().includes(query) ||
    c.vendorLabel.toLowerCase().includes(query);
  const filtered = state.conversations.filter(matches);
  const pinned = filtered.filter((c) => c.pinned);
  const recent = filtered.filter((c) => !c.pinned);

  els.pinnedSection.hidden = pinned.length === 0;
  els.pinnedSection.classList.toggle('collapsed', !state.groups.pinned);
  els.pinnedSection.querySelector('.group-heading').setAttribute('aria-expanded', String(state.groups.pinned));

  els.recentSection.classList.toggle('collapsed', !state.groups.recent);
  els.recentSection.querySelector('.group-heading').setAttribute('aria-expanded', String(state.groups.recent));

  function renderList(container, items, group) {
    container.replaceChildren();
    for (const item of items) {
      const row = document.createElement('div');
      row.className = `conversation-row${item.pinned ? ' is-pinned' : ''}${
        state.currentConversation?.id === item.id ? ' active' : ''
      }`;
      row.dataset.aiId = `sidebar.${group}.item.${item.id}`;
      row.setAttribute('role', 'listitem');

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'conversation-main';
      main.dataset.aiId = `sidebar.${group}.open.${item.id}`;
      main.title = `${item.title}\n${item.modelName}`;
      main.setAttribute('aria-label', `打开对话：${item.title}`);
      const title = document.createElement('span');
      title.className = 'conversation-title';
      title.textContent = item.title;
      main.appendChild(title);
      main.addEventListener('click', () => openConversation(item.id));

      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'conversation-pin';
      pin.dataset.aiId = `sidebar.${group}.pin.${item.id}`;
      pin.setAttribute('aria-label', item.pinned ? `取消置顶：${item.title}` : `置顶：${item.title}`);
      pin.title = item.pinned ? '取消置顶' : '置顶';
      pin.innerHTML = item.pinned ? PIN_FILLED_ICON : PIN_ICON;
      pin.addEventListener('click', (event) => {
        event.stopPropagation();
        togglePin(item.id, !item.pinned);
      });

      row.append(main, pin);
      container.appendChild(row);
    }
  }

  renderList(els.pinnedList, pinned, 'pinned');
  renderList(els.recentList, recent, 'recents');
  if (query) {
    els.recentEmpty.hidden = pinned.length + recent.length > 0;
    els.recentEmpty.textContent = '没有找到匹配的对话';
  } else {
    els.recentEmpty.hidden = pinned.length + recent.length > 0;
    els.recentEmpty.textContent = '还没有对话';
  }
  els.newChatBtn.classList.toggle('is-current-view', state.view === 'welcome');
}

function renderComposer() {
  const hasKey = state.settings.hasKey;
  const locked = state.view === 'conversation';
  const model =
    locked && state.currentConversation
      ? {
          key: state.currentConversation.modelKey,
          name: state.currentConversation.modelName,
          vendorLabel: state.currentConversation.vendorLabel,
        }
      : currentModel();
  const textLength = els.promptInput.value.trim().length;
  els.sendButton.disabled = state.busy || textLength === 0;
  els.composerForm.classList.toggle('is-busy', state.busy);
  els.promptInput.disabled = state.busy;
  els.sendButton.setAttribute('aria-busy', String(state.busy));
  els.sendButton.title = state.busy ? '正在思考' : '发送';
  els.composerHint.textContent = state.busy ? '正在等待回复' : 'Enter 发送 · Shift+Enter 换行';

  if (!hasKey) {
    els.modelLabel.textContent = '连接 OhMyGPT';
    els.modelVendorBadge.hidden = true;
  } else if (model) {
    els.modelLabel.textContent = model.name;
    els.modelVendorBadge.hidden = false;
    els.modelVendorBadge.textContent = model.vendorLabel;
  } else {
    els.modelLabel.textContent = '选择模型';
    els.modelVendorBadge.hidden = true;
  }
  els.modelButton.classList.toggle('is-locked', locked);
  els.modelButton.title = locked ? '当前对话的模型已固定；新对话可切换模型' : '选择模型';
  els.modelButton.disabled = state.busy;

  const agentMode =
    locked && state.currentConversation
      ? state.currentConversation.backend === 'dsh'
      : state.settings.chatMode === 'dsh';
  const helperMode =
    locked && state.currentConversation
      ? Boolean(state.currentConversation.helperEnabled)
      : agentMode && Boolean(state.settings.helperEnabled);
  els.modeLabel.textContent = helperMode ? 'Agent + 辅助' : agentMode ? 'Agent · DSH' : '普通对话';
  els.modeButton.classList.toggle('is-agent', agentMode);
  els.modeButton.classList.toggle('is-locked', locked);
  els.modeButton.title = locked
    ? '当前对话的后端已固定；新对话可切换普通/Agent 模式'
    : helperMode
      ? 'Agent + DeepSeek 辅助规划：仅结构化作本轮计划，不改写热前缀（实验）'
      : agentMode
      ? 'Agent 模式：隔离 DSH 运行时 + 9 个核心工具（实验；再点可开启 DeepSeek 辅助规划）'
      : '普通对话：三家原生直连与精确缓存策略';
  els.modeButton.disabled = state.busy;
  els.modeButton.setAttribute('aria-disabled', locked ? 'true' : 'false');

  const workspace = state.settings.lastWorkspace;
  els.workspaceLabel.textContent = workspace ? basename(workspace) : '选择工作目录';
  els.workspaceButton.title = workspace ? `当前对话的工作目录：${workspace}` : '选择工作目录';
  els.workspaceButton.classList.toggle('is-locked', locked);
  els.workspaceButton.disabled = state.busy;
  els.workspaceButton.setAttribute('aria-disabled', locked ? 'true' : 'false');
  els.modelButton.setAttribute('aria-disabled', locked ? 'true' : 'false');

  let notice = '';
  if (!hasKey) notice = '先连接 OhMyGPT 后即可开始对话';
  else if (!model && state.models.length) notice = '请选择一个模型';
  else if (state.catalogError) notice = state.catalogError;
  else if (state.modelsStale) notice = '当前使用上次缓存的模型目录';
  els.composerNotice.textContent = notice;
  els.composerNotice.hidden = !notice;
}

function cacheSummary(usage) {
  if (!usage || !usage.inputTokens) return null;
  const read = usage.cacheReadTokens || 0;
  const write = usage.cacheWriteTokens || 0;
  const ratio = Math.max(0, Math.min(1, read / usage.inputTokens));
  let kind = 'miss';
  let text = '本轮未命中缓存';
  if (read > 0) {
    kind = 'hit';
    text = `缓存读取 ${Math.round(ratio * 100)}%`;
  } else if (write > 0) {
    kind = 'write';
    text = '已写入缓存，等待下一轮复用';
  }
  return {
    kind,
    ratio,
    text,
    title:
      `输入 ${formatNumber(usage.inputTokens)} token · 输出 ${formatNumber(usage.outputTokens)} token\n` +
      `缓存读取 ${formatNumber(usage.cacheReadTokens)} · 缓存写入 ${formatNumber(usage.cacheWriteTokens)}\n` +
      '缓存命中取决于前缀长度、模型与时效；短对话可能尚未建立缓存。',
  };
}

function createUserMessage(text, id = 'pending') {
  const node = document.createElement('article');
  node.className = 'message message-user';
  node.dataset.aiId = `main.conversation.user.${id}`;
  node.textContent = text;
  return node;
}

function createReasoningBlock(text, aiId) {
  const details = document.createElement('details');
  details.className = 'thought-block';
  details.open = true;
  details.dataset.aiId = aiId;
  const summary = document.createElement('summary');
  summary.dataset.aiId = `${aiId}.toggle`;
  const label = document.createElement('span');
  label.textContent = '思考过程';
  const chevron = document.createElement('span');
  chevron.className = 'thought-chevron';
  chevron.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"></path></svg>';
  summary.append(label, chevron);
  const body = document.createElement('div');
  body.className = 'thought-body';
  body.dataset.aiId = `${aiId}.body`;
  body.appendChild(renderMarkdown(text));
  details.append(summary, body);
  return details;
}

async function toggleToolArchive(button, tool, aiId) {
  const row = button.closest('.tool-row');
  if (!row) return;
  const existing = row.nextElementSibling;
  if (existing && existing.classList.contains('tool-archive-content')) {
    existing.remove();
    button.textContent = '查看归档';
    return;
  }
  const original = button.textContent;
  button.textContent = '读取中…';
  try {
    const result = await api.readToolArchive(tool.archiveFile);
    const pre = document.createElement('pre');
    pre.className = 'tool-archive-content';
    pre.dataset.aiId = `${aiId}.archive`;
    pre.textContent =
      result.text + (result.truncated ? '\n\n… 内容过长，界面只展示前 200000 字符。' : '');
    row.after(pre);
    button.textContent = '收起归档';
  } catch (error) {
    button.textContent = original;
    toast(error.message || '读取归档失败', 'error');
  }
}

function createToolTrace(tools, aiId) {
  if (!Array.isArray(tools) || !tools.length) return null;
  const wrap = document.createElement('div');
  wrap.className = 'tool-trace';
  wrap.dataset.aiId = aiId;
  tools.forEach((tool, index) => {
    const row = document.createElement('div');
    row.className = `tool-row${tool.status === 'done' ? ' is-done' : ' is-running'}`;
    const dot = document.createElement('span');
    dot.className = 'tool-dot';
    const text = document.createElement('span');
    text.textContent = tool.name || '工具';
    const stateText = document.createElement('span');
    stateText.className = 'tool-state';
    if (tool.status === 'done') {
      const chars = Number(tool.resultChars || 0);
      stateText.textContent = chars > 0 ? `已完成 · ${formatNumber(chars)} 字符` : '已完成';
    } else {
      stateText.textContent = '执行中…';
    }
    row.append(dot, text, stateText);
    if (tool.archiveFile && tool.status === 'done') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tool-archive-button';
      button.dataset.aiId = `${aiId}.archive.${index}`;
      button.textContent = '查看归档';
      button.addEventListener('click', () => toggleToolArchive(button, tool, aiId));
      row.appendChild(button);
    }
    wrap.appendChild(row);
  });
  return wrap;
}

function createHelperPlanBlock(plan, aiId) {
  if (!plan) return null;
  const details = document.createElement('details');
  details.className = 'helper-plan';
  details.dataset.aiId = aiId;
  const summary = document.createElement('summary');
  summary.dataset.aiId = `${aiId}.toggle`;
  summary.textContent = 'DeepSeek 辅助规划（仅本轮）';
  const body = document.createElement('div');
  body.className = 'helper-plan-body';
  body.dataset.aiId = `${aiId}.body`;
  const lines = [
    `任务类型：${plan.taskType}`,
    `建议工具：${(plan.selectedTools || []).join('、') || '无'}`,
    `执行步骤：${plan.approach}`,
  ];
  if (plan.tailDistill) lines.push(`尾部摘要：${plan.tailDistill}`);
  body.textContent = lines.join('\n');
  details.append(summary, body);
  return details;
}

function createAssistantMessage(message, id) {
  const node = document.createElement('article');
  node.className = 'message message-assistant';
  node.dataset.aiId = `main.conversation.assistant.${id}`;

  const helperBlock = createHelperPlanBlock(message.meta?.helperPlan, `main.conversation.assistant.${id}.helper`);
  if (helperBlock) node.appendChild(helperBlock);
  if (message.meta?.helperError) {
    const note = document.createElement('div');
    note.className = 'helper-error';
    note.dataset.aiId = `main.conversation.assistant.${id}.helperError`;
    note.textContent = `辅助规划未生效（已直接执行）：${message.meta.helperError}`;
    node.appendChild(note);
  }
  if (message.reasoning) {
    node.appendChild(createReasoningBlock(message.reasoning, `main.conversation.assistant.${id}.reasoning`));
  }
  const toolTrace = createToolTrace(message.meta?.tools, `main.conversation.assistant.${id}.tools`);
  if (toolTrace) node.appendChild(toolTrace);

  const body = document.createElement('div');
  body.className = 'assistant-body';
  body.dataset.aiId = `main.conversation.assistant.${id}.text`;
  body.appendChild(renderMarkdown(message.content));
  node.appendChild(body);

  const meta = document.createElement('footer');
  meta.className = 'assistant-meta';
  const model = document.createElement('span');
  model.className = 'assistant-model';
  model.textContent = state.currentConversation?.modelName || 'AI';
  meta.appendChild(model);

  const cache = cacheSummary(message.usage);
  if (cache) {
    const pill = document.createElement('span');
    pill.className = `cache-pill${cache.kind === 'hit' ? '' : ' is-miss'}`;
    pill.dataset.aiId = `main.conversation.assistant.${id}.cache`;
    pill.textContent = cache.text;
    const policy = CACHE_POLICY_LABEL[state.currentConversation?.vendor];
    pill.title = policy ? `${cache.title}\n当前策略：${policy}` : cache.title;
    meta.appendChild(pill);
  }
  if (Number.isFinite(message.costCredits)) {
    const cost = document.createElement('span');
    cost.textContent = `${formatNumber(message.costCredits)} Credits`;
    cost.title = '本次请求在 OhMyGPT 的实际扣费（X-Cost-Credits）';
    meta.appendChild(cost);
  }
  node.appendChild(meta);
  return node;
}

function createPendingAssistant() {
  const node = document.createElement('article');
  node.className = 'message message-assistant';
  node.dataset.aiId = 'main.conversation.assistant.pending';
  const pending = state.pending || {};
  if (pending.reasoningText) {
    node.appendChild(createReasoningBlock(pending.reasoningText, 'main.conversation.assistant.pending.reasoning'));
  }
  const toolTrace = createToolTrace(pending.tools, 'main.conversation.assistant.pending.tools');
  if (toolTrace) node.appendChild(toolTrace);
  if (pending.replyText) {
    const body = document.createElement('div');
    body.className = 'assistant-body is-streaming';
    body.dataset.aiId = 'main.conversation.assistant.pending.text';
    body.textContent = pending.replyText;
    node.appendChild(body);
  }
  if (pending.reasoningText && pending.replyText) return node;
  const line = document.createElement('div');
  line.className = 'thinking-line';
  line.dataset.aiId = 'main.conversation.assistant.pending.status';
  const dots = document.createElement('span');
  dots.className = 'thinking-dots';
  dots.innerHTML = '<i></i><i></i><i></i>';
  const text = document.createElement('span');
  const activeTool = (pending.tools || []).find((item) => item.status !== 'done');
  text.textContent = activeTool
    ? `正在调用 ${activeTool.name}`
    : pending.reasoningText
      ? '正在整理回答'
      : '正在思考';
  line.append(dots, text);
  node.appendChild(line);
  return node;
}

let pendingRenderFrame = null;

function queuePendingRender() {
  if (pendingRenderFrame) return;
  pendingRenderFrame = requestAnimationFrame(() => {
    pendingRenderFrame = null;
    renderMessages({ scroll: true });
  });
}

function applyChatDelta(payload) {
  if (!state.pending || !payload || payload.requestId !== state.pending.requestId) return;
  if (payload.type === 'reasoning' && typeof payload.text === 'string') {
    state.pending.reasoningText += payload.text;
  } else if (payload.type === 'text' && typeof payload.text === 'string') {
    state.pending.replyText += payload.text;
  } else if (payload.type === 'tool' && payload.name) {
    if (!Array.isArray(state.pending.tools)) state.pending.tools = [];
    const item = { callId: payload.callId, name: payload.name, status: payload.status || 'running' };
    if (Number.isFinite(payload.resultChars)) item.resultChars = payload.resultChars;
    if (typeof payload.archiveFile === 'string') item.archiveFile = payload.archiveFile;
    const index = state.pending.tools.findIndex((tool) => tool.callId === item.callId);
    if (index >= 0) state.pending.tools[index] = item;
    else state.pending.tools.push(item);
  } else {
    return;
  }
  queuePendingRender();
}

function renderMessages({ scroll = false } = {}) {
  els.messageList.replaceChildren();
  const conversation = state.currentConversation;
  if (conversation) {
    for (const message of conversation.messages) {
      els.messageList.appendChild(
        message.role === 'user'
          ? createUserMessage(message.content, message.id)
          : createAssistantMessage(message, message.id),
      );
    }
  }
  if (state.pending) {
    els.messageList.appendChild(createUserMessage(state.pending.text, 'pending'));
    els.messageList.appendChild(createPendingAssistant());
  }
  if (scroll) {
    requestAnimationFrame(() => {
      els.messageScroller.scrollTop = els.messageScroller.scrollHeight;
    });
  }
}

function renderLayout({ scroll = false } = {}) {
  const conversation = state.currentConversation;
  state.view = conversation || state.pending ? 'conversation' : 'welcome';
  els.app.dataset.view = state.view;
  els.welcomeView.hidden = state.view !== 'welcome';
  els.conversationView.hidden = state.view !== 'conversation';
  updateSidebarChrome();
  updateGreeting();
  renderSidebar();
  renderComposer();
  renderMessages({ scroll });
  els.navBack.disabled = state.historyIndex <= 0;
  els.navForward.disabled = state.historyIndex >= state.historyStack.length - 1;
  els.navBack.setAttribute('aria-disabled', String(els.navBack.disabled));
  els.navForward.setAttribute('aria-disabled', String(els.navForward.disabled));
  uiNotify();
}

function applySettings(settings) {
  state.settings = { ...state.settings, ...settings };
  if (els.displayNameInput.value !== state.settings.displayName && document.activeElement !== els.displayNameInput) {
    els.displayNameInput.value = state.settings.displayName;
  }
  if (!state.settings.selectedModelKey) {
    const model = state.models[0];
    if (model) state.settings.selectedModelKey = model.key;
  }
}

function formatContext(length) {
  if (!length) return null;
  if (length >= 1_000_000) return `${Number((length / 1_000_000).toFixed(1))}M 上下文`;
  return `${Math.round(length / 1000)}K 上下文`;
}

function modelMeta(model) {
  const bits = [];
  if (/-\d{8}$/.test(model.id)) bits.push('快照版');
  const context = formatContext(model.contextLength);
  if (context) bits.push(context);
  return bits.join(' · ') || model.vendorLabel;
}

function recommendedModelFor(vendor) {
  const preferred = RECOMMENDED_KEYS[vendor];
  return (
    state.models.find((m) => m.key === preferred && m.vendor === vendor) ||
    state.models.find((m) => m.vendor === vendor) ||
    null
  );
}

function appendModelOption(container, model) {
  const option = document.createElement('button');
  option.type = 'button';
  option.className = `model-option${model.key === state.settings.selectedModelKey ? ' is-selected' : ''}`;
  option.dataset.aiId = `overlay.modelPicker.option.${model.key}`;
  option.dataset.modelKey = model.key;
  option.setAttribute('role', 'option');
  option.setAttribute('aria-selected', String(model.key === state.settings.selectedModelKey));
  option.title = model.id;

  const copy = document.createElement('span');
  copy.className = 'model-option-copy';
  const name = document.createElement('span');
  name.className = 'model-option-name';
  name.textContent = model.name;
  const meta = document.createElement('span');
  meta.className = 'model-option-meta';
  meta.textContent = modelMeta(model);
  copy.append(name, meta);
  if (state.settings.chatMode === 'dsh' && !AGENT_VERIFIED_KEYS.has(model.key)) {
    const badge = document.createElement('span');
    badge.className = 'model-agent-badge';
    badge.dataset.aiId = `overlay.modelPicker.unverified.${model.key}`;
    badge.textContent = 'DSH 未验证';
    badge.title = '该模型可尝试通过 DSH Agent 调用，但尚未逐个真实请求验证；失败会显示错误';
    copy.appendChild(badge);
  }
  option.appendChild(copy);
  option.insertAdjacentHTML('beforeend', CHECK_ICON);
  option.addEventListener('click', () => chooseModel(model.key));
  container.appendChild(option);
}

function appendRecommended(container, model) {
  const copyText = VENDOR_COPY[model.vendor] || {
    mark: model.vendorLabel.slice(0, 1),
    tag: model.vendorLabel,
    description: '可用模型',
  };
  const card = document.createElement('button');
  card.type = 'button';
  card.className = `model-recommend-card${model.key === state.settings.selectedModelKey ? ' is-selected' : ''}`;
  card.dataset.aiId = `overlay.modelPicker.recommend.${model.vendor}`;
  card.dataset.modelKey = model.key;
  card.title = model.id;

  const mark = document.createElement('span');
  mark.className = `model-vendor-mark is-${model.vendor}`;
  mark.textContent = copyText.mark;
  const copy = document.createElement('span');
  copy.className = 'model-recommend-copy';
  const nameRow = document.createElement('span');
  nameRow.className = 'model-recommend-name';
  const name = document.createElement('span');
  name.textContent = model.name;
  const tag = document.createElement('span');
  tag.className = 'model-recommend-tag';
  tag.textContent = copyText.tag;
  nameRow.append(name, tag);
  const desc = document.createElement('span');
  desc.className = 'model-recommend-desc';
  desc.textContent = copyText.description;
  copy.append(nameRow, desc);
  card.append(mark, copy);
  card.insertAdjacentHTML('beforeend', model.key === state.settings.selectedModelKey ? CHECK_ICON : ARROW_ICON);
  card.addEventListener('click', () => chooseModel(model.key));
  container.appendChild(card);
}

function renderModelMenu() {
  const open = state.modelMenuOpen;
  els.modelMenu.hidden = !open;
  els.modelScrim.hidden = !open;
  els.modelButton.setAttribute('aria-expanded', String(open));
  if (!open) return;
  els.modelMenuBody.replaceChildren();

  const empty = (text) => {
    const node = document.createElement('div');
    node.className = 'model-menu-empty';
    node.textContent = text;
    els.modelMenuBody.appendChild(node);
  };
  if (!state.settings.hasKey) {
    empty('先连接 OhMyGPT 密钥，才能加载模型目录。');
    return;
  }
  if (!state.models.length) {
    empty(state.catalogError || '没有可用的 DeepSeek、Claude 或 Gemini 模型。');
    return;
  }

  const query = state.modelMenuQuery.trim().toLowerCase();
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'model-search';
  search.placeholder = '搜索模型名称或厂商';
  search.value = state.modelMenuQuery;
  search.autocomplete = 'off';
  search.spellcheck = false;
  search.dataset.aiId = 'overlay.modelPicker.search';
  search.setAttribute('aria-label', '搜索模型');
  search.addEventListener('input', () => {
    state.modelMenuQuery = search.value;
    if (search.value.trim()) state.modelMenuMode = 'all';
    renderModelMenu();
    const fresh = els.modelMenuBody.querySelector('.model-search');
    if (fresh) {
      fresh.focus();
      fresh.setSelectionRange(fresh.value.length, fresh.value.length);
    }
  });
  els.modelMenuBody.appendChild(search);
  if (state.settings.chatMode === 'dsh') {
    const agentNote = document.createElement('p');
    agentNote.className = 'model-menu-hint';
    agentNote.dataset.aiId = 'overlay.modelPicker.agentNote';
    agentNote.textContent =
      'Agent 模式：三个常用推荐模型已逐一验证；其他模型也可选择，标有“DSH 未验证”，调用失败会给出清晰错误。';
    els.modelMenuBody.appendChild(agentNote);
  }

  if (state.modelMenuMode === 'recommended' && !query) {
    const row = document.createElement('div');
    row.className = 'model-section-row';
    const label = document.createElement('span');
    label.className = 'model-section-label';
    label.textContent = '常用推荐';
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'model-browse-link';
    all.dataset.aiId = 'overlay.modelPicker.browseAll';
    all.textContent = `全部 ${state.models.length} 个模型 →`;
    all.addEventListener('click', () => {
      state.modelMenuMode = 'all';
      state.modelMenuQuery = '';
      state.modelMenuVendor = currentModel()?.vendor || 'deepseek';
      renderModelMenu();
    });
    row.append(label, all);
    els.modelMenuBody.appendChild(row);

    const list = document.createElement('div');
    list.className = 'model-recommend-list';
    list.dataset.aiId = 'overlay.modelPicker.recommended';
    for (const vendor of ['deepseek', 'anthropic', 'google']) {
      const model = recommendedModelFor(vendor);
      if (model) appendRecommended(list, model);
    }
    els.modelMenuBody.appendChild(list);
    const hint = document.createElement('p');
    hint.className = 'model-menu-hint';
    hint.textContent = '推荐只是起步选项。需要其他型号时，进入全部模型搜索或按厂商浏览。';
    els.modelMenuBody.appendChild(hint);
    return;
  }

  const top = document.createElement('div');
  top.className = 'model-section-row';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'model-browse-link';
  back.dataset.aiId = 'overlay.modelPicker.back';
  back.textContent = '← 常用推荐';
  back.addEventListener('click', () => {
    state.modelMenuMode = 'recommended';
    state.modelMenuQuery = '';
    state.modelMenuVendor = currentModel()?.vendor || 'deepseek';
    renderModelMenu();
  });
  const hint = document.createElement('span');
  hint.className = 'model-section-label';
  hint.textContent = query ? '搜索结果' : '全部模型';
  top.append(back, hint);
  els.modelMenuBody.appendChild(top);

  if (!query) {
    if (!state.modelMenuVendor) {
      state.modelMenuVendor = currentModel()?.vendor || 'deepseek';
    }
    const tabs = document.createElement('div');
    tabs.className = 'model-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', '按厂商筛选');
    for (const vendor of ['deepseek', 'anthropic', 'google']) {
      const count = state.models.filter((m) => m.vendor === vendor).length;
      if (!count) continue;
      const vendorLabel = state.models.find((m) => m.vendor === vendor)?.vendorLabel || vendor;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `model-tab${state.modelMenuVendor === vendor ? ' is-active' : ''}`;
      tab.role = 'tab';
      tab.dataset.aiId = `overlay.modelPicker.tab.${vendor}`;
      tab.textContent = `${vendorLabel} · ${count}`;
      tab.setAttribute('aria-selected', String(state.modelMenuVendor === vendor));
      tab.addEventListener('click', () => {
        state.modelMenuVendor = vendor;
        renderModelMenu();
      });
      tabs.appendChild(tab);
    }
    els.modelMenuBody.appendChild(tabs);
  }

  let matches = state.models;
  if (query) {
    matches = matches.filter((m) =>
      `${m.name} ${m.id} ${m.vendorLabel} ${m.vendor}`.toLowerCase().includes(query),
    );
  } else {
    matches = matches.filter((m) => m.vendor === state.modelMenuVendor);
  }
  if (!matches.length) {
    empty('没有找到匹配的模型，换个关键词试试。');
    return;
  }
  if (query) {
    const list = document.createElement('div');
    list.className = 'model-list';
    for (const vendor of ['deepseek', 'anthropic', 'google']) {
      const items = matches.filter((m) => m.vendor === vendor);
      if (!items.length) continue;
      const title = document.createElement('div');
      title.className = 'model-group-title';
      title.textContent = `${items[0].vendorLabel} · ${items.length}`;
      list.appendChild(title);
      for (const model of items) appendModelOption(list, model);
    }
    els.modelMenuBody.appendChild(list);
  } else {
    const list = document.createElement('div');
    list.className = 'model-list';
    for (const model of matches) appendModelOption(list, model);
    els.modelMenuBody.appendChild(list);
    const foot = document.createElement('p');
    foot.className = 'model-menu-hint';
    foot.textContent = `只列出可固定到模型厂商自身上游的型号，共 ${matches.length} 个。`;
    els.modelMenuBody.appendChild(foot);
  }
}

function openModelPicker() {
  if (state.busy) return;
  if (state.view === 'conversation') {
    toast('当前对话的模型已固定；点“新对话”可以切换模型');
    return;
  }
  if (!state.settings.hasKey) {
    openSettings();
    return;
  }
  if (!state.models.length) {
    toast(state.catalogError || '模型目录尚未就绪，请刷新模型');
    return;
  }
  state.modelMenuOpen = true;
  state.modelMenuMode = 'recommended';
  state.modelMenuQuery = '';
  state.modelMenuVendor = currentModel()?.vendor || 'deepseek';
  renderModelMenu();
  uiNotify();
}

function closeModelMenu() {
  state.modelMenuOpen = false;
  state.modelMenuMode = 'recommended';
  state.modelMenuQuery = '';
  renderModelMenu();
  uiNotify();
}

async function chooseModel(key) {
  if (state.busy) return;
  if (state.view === 'conversation') {
    closeModelMenu();
    toast('当前对话的模型已固定；点“新对话”可以切换模型');
    return;
  }
  if (!state.models.some((m) => m.key === key)) return;
  state.settings.selectedModelKey = key;
  closeModelMenu();
  renderComposer();
  try {
    applySettings(await api.updateSettings({ selectedModelKey: key }));
  } catch (error) {
    toast(error.message, 'error');
  }
  uiNotify();
}

async function refreshModels({ manual = false } = {}) {
  if (!state.settings.hasKey) {
    openSettings();
    return;
  }
  try {
    const result = await api.listModels({ refresh: true });
    state.models = result.models;
    state.modelsStale = Boolean(result.stale);
    state.catalogError = null;
    if (result.selectedModelKey) {
      state.settings.selectedModelKey = result.selectedModelKey;
    }
    renderLayout();
    renderSettingsState();
    if (manual) toast('模型目录已更新');
  } catch (error) {
    state.catalogError = error.message;
    renderComposer();
    toast(error.message, 'error');
  }
}

async function togglePin(id, pinned) {
  if (state.busy) return;
  try {
    const result = await api.pinSession(id, pinned);
    state.conversations = result.conversations;
    renderSidebar();
    uiNotify();
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function openConversation(id, { fromHistory = false } = {}) {
  if (state.busy) {
    toast('正在等待当前回复，请稍候');
    return;
  }
  if (state.currentConversation?.id === id) {
    if (!fromHistory) closeModelMenu();
    return;
  }
  try {
    const conversation = await api.getSession(id);
    if (!conversation) {
      toast('这个会话已经不存在', 'error');
      return;
    }
    state.currentConversation = conversation;
    if (!fromHistory) pushHistory(id);
    closeModelMenu();
    renderLayout({ scroll: true });
    focusComposer();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function newChat() {
  if (state.busy) {
    toast('正在等待当前回复，请稍候');
    return;
  }
  state.currentConversation = null;
  state.pending = null;
  state.lastError = null;
  closeModelMenu();
  pushHistory(null);
  renderLayout();
  focusComposer();
}

async function navigateHistory(delta) {
  if (state.busy) {
    toast('正在等待当前回复，请稍候');
    return;
  }
  const nextIndex = state.historyIndex + delta;
  if (nextIndex < 0 || nextIndex >= state.historyStack.length) return;
  state.historyIndex = nextIndex;
  const id = state.historyStack[nextIndex];
  if (id === null) {
    state.currentConversation = null;
    closeModelMenu();
    renderLayout();
    focusComposer();
  } else {
    await openConversation(id, { fromHistory: true });
  }
  els.navBack.disabled = state.historyIndex <= 0;
  els.navForward.disabled = state.historyIndex >= state.historyStack.length - 1;
  uiNotify();
}

async function toggleSidebar() {
  const collapsed = !state.settings.sidebarCollapsed;
  state.settings.sidebarCollapsed = collapsed;
  updateSidebarChrome();
  uiNotify();
  try {
    applySettings(await api.updateSettings({ sidebarCollapsed: collapsed }));
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function chooseWorkspace() {
  if (state.busy) return;
  if (state.view === 'conversation') {
    toast('当前对话的工作目录已固定；新对话可重新选择');
    return;
  }
  try {
    const result = await api.chooseWorkspace();
    if (!result.path) return;
    applySettings(result.settings || { lastWorkspace: result.path });
    renderLayout();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function autoResizeInput() {
  const input = els.promptInput;
  input.style.height = 'auto';
  input.style.height = `${Math.min(190, Math.max(30, input.scrollHeight))}px`;
  input.style.overflowY = input.scrollHeight > 190 ? 'auto' : 'hidden';
}

function focusComposer() {
  requestAnimationFrame(() => {
    if (!state.settingsOpen) els.promptInput.focus();
  });
}

async function handleSend() {
  if (state.busy) return;
  const rawText = els.promptInput.value;
  const text = rawText.trim();
  if (!text) return;
  if (!state.settings.hasKey) {
    toast('先连接 OhMyGPT 密钥');
    openSettings();
    return;
  }
  if (!state.models.length) {
    toast(state.catalogError || '模型目录尚未就绪，请刷新模型');
    openSettings();
    return;
  }
  let request;
  if (state.view === 'conversation' && state.currentConversation) {
    request = { conversationId: state.currentConversation.id, text };
  } else {
    const model = currentModel();
    if (!model) {
      toast('请先选择一个模型');
      openModelPicker();
      return;
    }
    request = {
      conversationId: null,
      modelKey: model.key,
      workspace: state.settings.lastWorkspace || null,
      backend: state.settings.chatMode === 'dsh' ? 'dsh' : 'direct',
      helperEnabled: state.settings.chatMode === 'dsh' && state.settings.helperEnabled === true,
      text,
    };
  }
  request.requestId = crypto.randomUUID();
  const wasWelcome = state.view === 'welcome';
  state.busy = true;
  state.lastError = null;
  state.pending = {
    text,
    requestId: request.requestId,
    reasoningText: '',
    replyText: '',
    tools: [],
  };
  els.promptInput.value = '';
  autoResizeInput();
  closeModelMenu();
  renderLayout({ scroll: true });
  try {
    const result = await api.sendMessage(request);
    if (pendingRenderFrame) {
      cancelAnimationFrame(pendingRenderFrame);
      pendingRenderFrame = null;
    }
    state.conversations = result.conversations;
    state.currentConversation = result.conversation;
    state.pending = null;
    state.busy = false;
    if (wasWelcome) pushHistory(result.conversation.id);
    renderLayout({ scroll: true });
    focusComposer();
  } catch (error) {
    if (pendingRenderFrame) {
      cancelAnimationFrame(pendingRenderFrame);
      pendingRenderFrame = null;
    }
    state.pending = null;
    state.busy = false;
    state.lastError = error.message;
    els.promptInput.value = rawText;
    autoResizeInput();
    renderLayout();
    toast(error.message || '发送失败', 'error', 5000);
    focusComposer();
  }
}

function renderSettingsState() {
  const hasKey = state.settings.hasKey;
  const source = state.settings.keySource;
  if (!hasKey) {
    els.keyStatus.textContent = '尚未设置密钥';
    els.keyStatus.className = 'key-status';
    els.apiKeyInput.placeholder = 'sk-...';
  } else if (source === 'env') {
    els.keyStatus.textContent = '已连接（开发环境提供的测试密钥，不会保存到磁盘）';
    els.keyStatus.className = 'key-status is-ok';
    els.apiKeyInput.placeholder = '已连接；输入新密钥可替换保存';
  } else {
    els.keyStatus.textContent = `已保存密钥 · ${state.models.length} 个可用模型`;
    els.keyStatus.className = 'key-status is-ok';
    els.apiKeyInput.placeholder = '已保存密钥；输入新密钥可替换';
  }
  els.dataPath.textContent = state.userDataPath || '';
  if (document.activeElement !== els.displayNameInput) {
    els.displayNameInput.value = state.settings.displayName || '朋友';
  }
}

function openSettings() {
  state.settingsOpen = true;
  state.modelMenuOpen = false;
  renderModelMenu();
  renderSettingsState();
  els.drawerScrim.hidden = false;
  els.settingsDrawer.classList.add('is-open');
  els.settingsDrawer.setAttribute('aria-hidden', 'false');
  setTimeout(() => {
    if (!hasStoredKeyDisplayed()) els.apiKeyInput.focus();
    else els.closeSettings.focus();
  }, 60);
  uiNotify();
}

function hasStoredKeyDisplayed() {
  return Boolean(state.settings.hasKey);
}

function closeSettings() {
  state.settingsOpen = false;
  els.settingsDrawer.classList.remove('is-open');
  els.settingsDrawer.setAttribute('aria-hidden', 'true');
  els.drawerScrim.hidden = true;
  els.apiKeyInput.value = '';
  renderSettingsState();
  focusComposer();
  uiNotify();
}

async function saveKey(event) {
  event?.preventDefault();
  if (state.keyBusy) return;
  const key = els.apiKeyInput.value.trim();
  if (!key) {
    els.keyStatus.textContent = '请输入 OhMyGPT 密钥';
    els.keyStatus.className = 'key-status is-error';
    els.apiKeyInput.focus();
    return;
  }
  state.keyBusy = true;
  els.saveKeyBtn.disabled = true;
  els.saveKeyBtn.textContent = '正在验证…';
  els.keyStatus.textContent = '正在向 OhMyGPT 验证密钥并拉取模型目录…';
  els.keyStatus.className = 'key-status';
  try {
    const result = await api.saveKey(key);
    state.models = result.models;
    state.modelsStale = false;
    state.catalogError = null;
    applySettings(result.settings);
    if (result.selectedModelKey) state.settings.selectedModelKey = result.selectedModelKey;
    els.apiKeyInput.value = '';
    els.keyStatus.textContent = `验证成功，已加载 ${state.models.length} 个可用模型`;
    els.keyStatus.className = 'key-status is-ok';
    renderLayout();
    toast('OhMyGPT 已连接');
    setTimeout(() => {
      if (state.settingsOpen) closeSettings();
    }, 500);
  } catch (error) {
    state.lastError = error.message;
    els.keyStatus.textContent = error.message || '验证失败';
    els.keyStatus.className = 'key-status is-error';
  } finally {
    state.keyBusy = false;
    els.saveKeyBtn.disabled = false;
    els.saveKeyBtn.textContent = '验证并保存';
    uiNotify();
  }
}

async function saveDisplayName() {
  const next = els.displayNameInput.value.trim();
  if (!next) {
    els.displayNameInput.focus();
    return;
  }
  try {
    applySettings(await api.updateSettings({ displayName: next }));
    renderLayout();
    toast('称呼已保存');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function bindEvents() {
  els.sidebarToggle.addEventListener('click', toggleSidebar);
  els.navBack.addEventListener('click', () => navigateHistory(-1));
  els.navForward.addEventListener('click', () => navigateHistory(1));
  els.newChatBtn.addEventListener('click', newChat);
  els.accountButton.addEventListener('click', openSettings);
  els.closeSettings.addEventListener('click', closeSettings);
  els.drawerScrim.addEventListener('click', closeSettings);
  els.workspaceButton.addEventListener('click', chooseWorkspace);
  els.modeButton.addEventListener('click', async () => {
    if (state.busy) return;
    if (state.view === 'conversation') {
      toast('当前对话的后端已固定；点“新对话”可切换普通/Agent 模式');
      return;
    }
    let nextMode;
    let nextHelper = false;
    if (state.settings.chatMode !== 'dsh') nextMode = 'dsh';
    else if (!state.settings.helperEnabled) {
      nextMode = 'dsh';
      nextHelper = true;
    } else nextMode = 'direct';
    try {
      const patch = { chatMode: nextMode, helperEnabled: nextHelper };
      if (nextMode === 'dsh') patch.selectedModelKey = RECOMMENDED_KEYS.deepseek;
      applySettings(await api.updateSettings(patch));
      renderLayout();
      toast(
        nextHelper
          ? 'Agent + DeepSeek 辅助（实验）：每轮只生成结构化作轮规划并附到当前用户消息末尾，不改写已有热前缀'
          : nextMode === 'dsh'
          ? 'Agent 模式（实验）：隔离 DSH、DeepSeek 工具与记忆；首次使用会初始化私有环境'
          : '普通对话：三家原生直连与各自的精确缓存策略',
        'normal',
        4200,
      );
    } catch (error) {
      toast(error.message, 'error');
    }
  });
  els.modelButton.addEventListener('click', async (event) => {
    event.stopPropagation();
    if (!state.models.length) {
      await refreshModels();
      if (!state.models.length) return;
    }
    openModelPicker();
  });
  els.modelScrim.addEventListener('click', closeModelMenu);
  els.modelMenuClose.addEventListener('click', closeModelMenu);
  els.composerForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleSend();
  });
  els.promptInput.addEventListener('input', () => {
    autoResizeInput();
    renderComposer();
  });
  els.promptInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      handleSend();
    }
  });
  els.keyForm.addEventListener('submit', saveKey);
  els.saveNameBtn.addEventListener('click', saveDisplayName);
  els.displayNameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveDisplayName();
    }
  });
  els.openDataButton.addEventListener('click', () => api.showDataFolder().catch((e) => toast(e.message, 'error')));
  els.searchToggle.addEventListener('click', () => {
    state.searchOpen = !state.searchOpen;
    els.searchPanel.hidden = !state.searchOpen;
    els.searchToggle.classList.toggle('is-active', state.searchOpen);
    els.searchToggle.setAttribute('aria-expanded', String(state.searchOpen));
    if (state.searchOpen) els.searchInput.focus();
    else {
      els.searchInput.value = '';
      state.searchQuery = '';
      renderSidebar();
    }
  });
  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value;
    renderSidebar();
    uiNotify();
  });
  document.querySelectorAll('.group-heading').forEach((heading) => {
    heading.addEventListener('click', () => {
      const group = heading.dataset.group;
      state.groups[group] = !state.groups[group];
      renderSidebar();
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (state.settingsOpen) closeSettings();
      else if (state.modelMenuOpen) {
        closeModelMenu();
        uiNotify();
      }
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      newChat();
    }
  });
}

function implicitRole(el) {
  if (el.getAttribute('role')) return el.getAttribute('role');
  const tag = el.tagName.toLowerCase();
  if (tag === 'button') return 'button';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'input') return el.type === 'search' ? 'searchbox' : 'textbox';
  if (tag === 'aside') return 'complementary';
  if (tag === 'main') return 'main';
  if (tag === 'form') return 'form';
  if (tag === 'section') return 'region';
  return null;
}

function visible(el) {
  if (el.hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  return true;
}

function treeFor(el) {
  if (!visible(el)) return null;
  const childNodes = [];
  for (const child of el.children) {
    const built = treeFor(child);
    if (!built) continue;
    if (built.id) childNodes.push(built);
    else childNodes.push(...built.children);
  }
  const id = el.dataset.aiId || null;
  if (!id) return { children: childNodes };
  const node = { id };
  const role = implicitRole(el);
  if (role) node.role = role;
  const label = el.getAttribute('aria-label');
  if (label) node.label = label;
  if ('disabled' in el) node.disabled = Boolean(el.disabled);
  if (el.getAttribute('aria-expanded') != null) node.expanded = el.getAttribute('aria-expanded') === 'true';
  if (el.getAttribute('aria-selected') != null) node.selected = el.getAttribute('aria-selected') === 'true';
  if (el.getAttribute('aria-disabled') != null) node.ariaDisabled = el.getAttribute('aria-disabled') === 'true';
  if (el instanceof HTMLInputElement) {
    node.value = el.type === 'password' ? '' : el.value;
    node.inputType = el.type;
    if (el.placeholder) node.placeholder = el.placeholder;
  } else if (el instanceof HTMLTextAreaElement) {
    node.value = el.value;
    if (el.placeholder) node.placeholder = el.placeholder;
  }
  const hasTextId = id && childNodes.length === 0 && !['button', 'textbox', 'searchbox'].includes(role);
  if (hasTextId) node.text = el.textContent.trim().slice(0, 8000);
  if (childNodes.length) node.children = childNodes;
  return node;
}

function getState() {
  return {
    view: state.view,
    conversationId: state.currentConversation?.id || null,
    selectedModelKey: state.settings.selectedModelKey || null,
    currentModelKey: state.currentConversation?.modelKey || null,
    busy: state.busy,
    pending: state.pending
      ? {
          text: state.pending.text,
          reasoningChars: state.pending.reasoningText.length,
          replyChars: state.pending.replyText.length,
          toolCount: (state.pending.tools || []).length,
        }
      : null,
    settingsOpen: state.settingsOpen,
    chatMode: state.currentConversation?.backend || state.settings.chatMode || 'direct',
    helperEnabled:
      state.currentConversation?.backend === 'dsh'
        ? Boolean(state.currentConversation.helperEnabled)
        : state.settings.chatMode === 'dsh' && Boolean(state.settings.helperEnabled),
    modelMenuOpen: state.modelMenuOpen,
    modelMenuMode: state.modelMenuMode,
    modelMenuVendor: state.modelMenuVendor,
    modelMenuQuery: state.modelMenuQuery,
    sidebarCollapsed: Boolean(state.settings.sidebarCollapsed),
    searchOpen: state.searchOpen,
    searchQuery: state.searchQuery,
    hasKey: state.settings.hasKey,
    modelsStale: state.modelsStale,
    modelCount: state.models.length,
    conversationCount: state.conversations.length,
    lastError: state.lastError,
    displayName: state.settings.displayName,
  };
}

async function invoke(action, args = {}) {
  switch (action) {
    case 'newChat':
      newChat();
      return getState();
    case 'openModelPicker':
      openModelPicker();
      return getState();
    case 'closeModelPicker':
      if (state.modelMenuOpen) closeModelMenu();
      return getState();
    case 'browseModels':
      if (!state.modelMenuOpen) openModelPicker();
      if (state.modelMenuOpen) {
        state.modelMenuMode = 'all';
        state.modelMenuVendor = args.vendor || state.modelMenuVendor || 'deepseek';
        state.modelMenuQuery = '';
        renderModelMenu();
        uiNotify();
      }
      return getState();
    case 'openConversation':
      await openConversation(args.id);
      return getState();
    case 'toggleSidebar':
      await toggleSidebar();
      return getState();
    case 'openSettings':
      openSettings();
      return getState();
    case 'closeSettings':
      closeSettings();
      return getState();
    case 'selectModel':
      await chooseModel(args.key);
      return getState();
    case 'setInput':
      els.promptInput.value = String(args.text || '');
      autoResizeInput();
      renderComposer();
      uiNotify();
      return getState();
    case 'sendMessage':
      if (typeof args.text === 'string') {
        els.promptInput.value = args.text;
        autoResizeInput();
        renderComposer();
      }
      await handleSend();
      return getState();
    case 'pinConversation':
      await togglePin(args.id, Boolean(args.pinned));
      return getState();
    case 'setSearch':
      if (!state.searchOpen) {
        state.searchOpen = true;
        els.searchPanel.hidden = false;
        els.searchToggle.classList.add('is-active');
        els.searchToggle.setAttribute('aria-expanded', 'true');
      }
      state.searchQuery = String(args.query || '');
      els.searchInput.value = state.searchQuery;
      renderSidebar();
      uiNotify();
      return getState();
    case 'refreshModels':
      await refreshModels({ manual: true });
      return getState();
    case 'chooseWorkspace':
      await chooseWorkspace();
      return getState();
    case 'setDisplayName':
      els.displayNameInput.value = String(args.name || '');
      await saveDisplayName();
      return getState();
    default:
      throw new Error(`未知界面动作：${action}`);
  }
}

function installCodeInterface() {
  window.__ASTER_UI__ = Object.freeze({
    getTree: () => treeFor(els.app),
    getState,
    invoke,
    subscribe(fn) {
      if (typeof fn !== 'function') throw new Error('订阅者必须是函数');
      state.uiListeners.add(fn);
      return () => state.uiListeners.delete(fn);
    },
  });
}

async function init() {
  installCodeInterface();
  api.onChatDelta(applyChatDelta);
  bindEvents();
  startGreetingClock();
  try {
    const boot = await api.bootstrap();
    state.userDataPath = boot.userDataPath;
    state.models = boot.models || [];
    state.modelsStale = Boolean(boot.modelsStale);
    state.catalogError = boot.catalogError || null;
    state.conversations = boot.conversations || [];
    applySettings(boot.settings);
    if (state.settings.selectedModelKey == null && state.models.length) {
      const preferred = state.models.find((m) => m.vendor === 'deepseek') || state.models[0];
      state.settings.selectedModelKey = preferred.key;
    }
    els.displayNameInput.value = state.settings.displayName || '朋友';
    els.apiKeyInput.placeholder = state.settings.hasKey ? '已保存密钥；输入新密钥可替换' : 'sk-...';
    renderLayout();
    autoResizeInput();
    if (!state.settings.hasKey) openSettings();
    else {
      renderSettingsState();
      focusComposer();
      if (state.catalogError) toast(state.catalogError, 'error', 5000);
    }
  } catch (error) {
    state.lastError = error.message;
    toast(error.message || '启动失败', 'error', 5000);
    renderLayout();
  }
}

init();
