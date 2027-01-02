const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  safeStorage,
  Menu,
  nativeTheme,
  shell,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { SettingsStore, writePrivateFile } = require('./settings');
const { SessionStore, summary } = require('./sessions');
const {
  fetchModelCatalog,
  chooseDefaultModel,
} = require('./providers/catalog');
const { sendNative } = require('./providers');
const { OHMYGPT_BASE_URL } = require('./constants');
const { DshRuntime } = require('./dsh/runtime');
const { provisionDshHome } = require('./dsh/provision');
const { pruneToolArchives } = require('./dsh/archives');
const { dshRouteForModel } = require('./dsh/routes');
const { planWithDeepSeek, helperText } = require('./helper');
const { createUiControlServer } = require('./uiControl');

app.setName('Aster');
if (process.env.ASTER_USER_DATA) {
  app.setPath('userData', process.env.ASTER_USER_DATA);
}

let mainWindow = null;
let settingsStore = null;
let sessionStore = null;
let modelsCache = null;
let modelsStale = false;
let dshRuntime = null;
let dshCwd = null;
let dshRouteKey = null;
let dshKnownSessions = new Set();
let uiControlServer = null;
const dshCollectors = new Map();
function modelsCachePath() {
  return path.join(app.getPath('userData'), 'models-cache.json');
}

function loadCachedModels() {
  try {
    const parsed = JSON.parse(fs.readFileSync(modelsCachePath(), 'utf8'));
    if (Array.isArray(parsed?.models)) return parsed.models;
  } catch {}
  return null;
}

function saveModelsCache(models) {
  try {
    writePrivateFile(modelsCachePath(), JSON.stringify({ models }, null, 2));
  } catch {}
}

function selectModel(selectedKey) {
  const selected = chooseDefaultModel(modelsCache || [], selectedKey);
  if (selected && selected !== settingsStore.getPublicSettings().selectedModelKey) {
    settingsStore.update({ selectedModelKey: selected });
  }
  return selected;
}

async function ensureModels({ refresh = false } = {}) {
  if (modelsCache && !refresh) return modelsCache;
  const apiKey = settingsStore.getApiKey();
  if (!apiKey) throw new Error('请先设置 OhMyGPT 密钥');
  if (!refresh) {
    const cached = loadCachedModels();
    if (cached && cached.length) {
      modelsCache = cached;
      modelsStale = true;
      selectModel(settingsStore.getPublicSettings().selectedModelKey);
      return modelsCache;
    }
  }
  try {
    modelsCache = await fetchModelCatalog(apiKey, { baseUrl: OHMYGPT_BASE_URL });
    modelsStale = false;
    saveModelsCache(modelsCache);
    selectModel(settingsStore.getPublicSettings().selectedModelKey);
    return modelsCache;
  } catch (error) {
    const cached = loadCachedModels();
    if (cached && cached.length) {
      modelsCache = cached;
      modelsStale = true;
      selectModel(settingsStore.getPublicSettings().selectedModelKey);
      return modelsCache;
    }
    throw error;
  }
}

async function ensureDshRuntime(apiKey, cwd, model) {
  const route = dshRouteForModel(model);
  if (!route) throw new Error('该模型没有可用的 DSH Agent 路由');
  const routeKey = model.key;
  fs.mkdirSync(cwd, { recursive: true });
  if (dshRuntime && dshCwd === cwd && dshRouteKey === routeKey) return dshRuntime;
  if (dshRuntime) {
    await dshRuntime.stop();
    dshRuntime = null;
    dshCwd = null;
    dshRouteKey = null;
    dshKnownSessions = new Set();
  }
  const dshHome = path.join(app.getPath('userData'), 'dsh-home');
  await provisionDshHome({
    dshHome,
    appRoot: app.isPackaged ? process.resourcesPath : app.getAppPath(),
    dshBin: process.env.ASTER_DSH_BIN || undefined,
    env: process.env,
    models: modelsCache || [model],
  });
  const runtime = new DshRuntime({ dshHome, cwd, env: { ASTER_API_KEY: apiKey } });
  runtime.on('session.event', (params) => {
    const collector = dshCollectors.get(params?.sessionId);
    if (!collector) return;
    const event = params.event || {};
    const sendDelta = (payload) => {
      if (collector.requestId && collector.sender && !collector.sender.isDestroyed()) {
        collector.sender.send('chat:delta', { requestId: collector.requestId, ...payload });
      }
    };
    if (event.type === 'assistant/message') {
      collector.message = event.data?.message || null;
      collector.usage = event.data?.usage || null;
    } else if (event.type === 'turn/end') {
      collector.turnReason = event.data?.reason || null;
    } else if (event.type === 'tool/call') {
      const data = event.data || {};
      const name = data.name || data.toolName || data.call?.name || '工具';
      const callId = data.callId || data.id || data.call?.id || `${name}-${collector.tools.length}`;
      const tool = { callId, name, status: 'running' };
      collector.tools.push(tool);
      sendDelta({ type: 'tool', ...tool });
    } else if (event.type === 'tool/result') {
      const data = event.data || {};
      const message = data.message || {};
      const callId = message.toolCallId || message.source?.callId || data.callId;
      const tool =
        collector.tools.findLast((item) => item.callId === callId) ||
        collector.tools.findLast((item) => item.status === 'running') ||
        collector.tools.at(-1);
      if (tool) {
        tool.status = 'done';
        tool.resultChars = (message.content || []).reduce(
          (sum, block) => sum + String(block?.text || '').length,
          0,
        );
        const resultText = (message.content || [])
          .map((block) => String(block?.text || ''))
          .join('\n');
        const archive = resultText.match(/完整工具结果已归档：([^\]\n]+)/);
        if (archive) tool.archiveFile = archive[1].trim();
        sendDelta({ type: 'tool', ...tool });
      }
    }
  });
  runtime.start();
  await runtime.initialize({
    cwd,
    provider: route.provider,
    model: route.model,
    maxTokens: 4096,
  });
  dshRuntime = runtime;
  dshCwd = cwd;
  dshRouteKey = routeKey;
  dshKnownSessions = new Set();
  return runtime;
}

function register(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      if (mainWindow && event.sender !== mainWindow.webContents) {
        throw new Error('不允许的调用来源');
      }
      return { ok: true, data: await handler(...args, event) };
    } catch (error) {
      const message =
        error && typeof error.message === 'string' ? error.message : '操作失败';
      return { ok: false, error: { message } };
    }
  });
}

function registerIpc() {
  register('app:bootstrap', async () => {
    let models = [];
    let catalogError = null;
    if (settingsStore.hasKey()) {
      try {
        // Refresh at launch, falling back to the last cached catalog on failure.
        models = await ensureModels({ refresh: true });
      } catch (error) {
        catalogError = error.message;
      }
    }
    return {
      settings: settingsStore.getPublicSettings(),
      models,
      modelsStale,
      catalogError,
      conversations: sessionStore.list(),
      userDataPath: app.getPath('userData'),
    };
  });

  register('settings:update', async (patch) => settingsStore.update(patch));

  register('settings:saveKey', async (key) => {
    const candidate = String(key || '').trim();
    if (!candidate) throw new Error('请输入 OhMyGPT 密钥');
    // Validate first; only persist after the relay accepts this credential.
    const models = await fetchModelCatalog(candidate, { baseUrl: OHMYGPT_BASE_URL });
    const settings = settingsStore.setApiKey(candidate);
    modelsCache = models;
    modelsStale = false;
    saveModelsCache(models);
    selectModel(settings.selectedModelKey);
    return {
      settings: settingsStore.getPublicSettings(),
      models,
      selectedModelKey: selectModel(settingsStore.getPublicSettings().selectedModelKey),
    };
  });

  register('settings:clearKey', async () => {
    modelsCache = null;
    try {
      fs.unlinkSync(modelsCachePath());
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const settings = settingsStore.clearApiKey();
    return { settings, models: [] };
  });

  register('models:list', async ({ refresh = false } = {}) => {
    const models = await ensureModels({ refresh });
    return {
      models,
      stale: modelsStale,
      selectedModelKey: selectModel(settingsStore.getPublicSettings().selectedModelKey),
    };
  });

  register('sessions:list', async () => sessionStore.list());
  register('sessions:get', async (id) => sessionStore.get(id));
  register('sessions:pin', async (id, pinned) => {
    const updated = sessionStore.setPinned(id, pinned);
    return { conversation: updated, conversations: sessionStore.list() };
  });
  register('sessions:delete', async (id) => {
    const removed = sessionStore.remove(id);
    return { removed, conversations: sessionStore.list() };
  });

  register('workspace:choose', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择工作目录',
      buttonLabel: '选择此目录',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return { path: null };
    const settings = settingsStore.update({ lastWorkspace: result.filePaths[0] });
    return { path: settings.lastWorkspace, settings };
  });

  register('chat:send', async (request, event) => {
    const text = String(request?.text || '').trim();
    if (!text) throw new Error('消息不能为空');
    if (text.length > 120000) throw new Error('单条消息过长，请控制在 120000 字符以内');
    const apiKey = settingsStore.getApiKey();
    if (!apiKey) throw new Error('请先设置 OhMyGPT 密钥');

    let models = modelsCache;
    if (!models || !models.length) models = await ensureModels();

    let conversation;
    let model;
    if (request.conversationId) {
      conversation = sessionStore.get(request.conversationId);
      if (!conversation) throw new Error('这个会话已经不存在');
      model = models.find((m) => m.key === conversation.modelKey);
      if (!model) throw new Error('当前会话的模型暂不可用；请新建对话并选择其他模型');
    } else {
      model = models.find((m) => m.key === request.modelKey);
      if (!model) throw new Error('请选择一个可用模型');
      conversation = sessionStore.createDraft({
        model,
        workspace: request.workspace || null,
        thinking: request.thinking !== false,
        backend: request.backend === 'dsh' ? 'dsh' : 'direct',
        helperEnabled: request.backend === 'dsh' && request.helperEnabled === true,
      });
    }

    const backend = conversation.backend || 'direct';
    if (backend === 'dsh') {
      if (!dshRouteForModel(model)) {
        throw new Error('DSH Agent 模式仅支持模型目录中的 DeepSeek/Claude/Gemini 原生文本模型；请切回普通对话或选择其他模型');
      }
      const cwd =
        conversation.workspace || path.join(app.getPath('userData'), 'dsh-workspace');
      const runtime = await ensureDshRuntime(apiKey, cwd, model);
      let helperPlan = null;
      let helperError = null;
      if (conversation.helperEnabled) {
        try {
          helperPlan = (await planWithDeepSeek({ apiKey, text })).plan;
        } catch (error) {
          // Planning is optional and must never block the main Agent turn.
          helperError = error.message;
        }
      }
      const queryText = helperPlan ? helperText(text, helperPlan) : text;
      const collector = {
        tools: [],
        requestId: typeof request.requestId === 'string' ? request.requestId : null,
        sender: event.sender,
      };
      dshCollectors.set(conversation.id, collector);
      try {
        if (conversation.messages.length > 0 && !dshKnownSessions.has(conversation.id)) {
          // A persisted DSH session must be adopted after a runtime restart.
          await runtime.request('session/resume', { sessionId: conversation.id });
          dshKnownSessions.add(conversation.id);
        }
        await runtime.query(conversation.id, queryText);
        await runtime.wait(conversation.id, 180000);
        dshKnownSessions.add(conversation.id);
      } finally {
        dshCollectors.delete(conversation.id);
      }
      const blocks = collector.message?.content || [];
      const assistantText = blocks
        .filter((b) => b?.type === 'text')
        .map((b) => b.text || '')
        .join('');
      if (!assistantText) throw new Error('DSH 没有返回可显示的文本');
      const reasoningText = blocks
        .filter((b) => b?.type === 'reasoning')
        .map((b) => b.text || '')
        .join('\n');
      const raw = collector.usage || {};
      const uncachedInput = Number(raw.inputTokens || 0);
      const cacheRead = Number(raw.cacheReadTokens || 0);
      const cacheWrite = Number(raw.cacheWriteTokens || 0);
      const usage = {
        // DSH reports uncached input separately from cache reads/writes.
        inputTokens: uncachedInput + cacheRead + cacheWrite,
        outputTokens: Number(raw.outputTokens || 0),
        cacheReadTokens: cacheRead,
        cacheWriteTokens: cacheWrite,
        totalTokens: Number(raw.totalTokens || 0),
      };
      const result = {
        state: { ...conversation.providerState, dshSessionId: conversation.id },
        assistantText,
        reasoningText,
        usage,
        costCredits: null,
        meta: {
          responseId: collector.message?.id || null,
          responseModel: conversation.pinnedModel,
          finishReason: collector.turnReason?.kind || null,
          backend: 'dsh',
          tools: collector.tools,
          helperPlan,
          helperError,
        },
      };
      const saved = sessionStore.commitTurn(conversation, {
        userText: text,
        result,
        usage,
        costCredits: null,
      });
      pruneToolArchives(path.join(app.getPath('userData'), 'dsh-home', 'tool-results'));
      return { conversation: saved, summary: summary(saved), conversations: sessionStore.list() };
    }

    const thinking = Boolean(conversation.thinkingEnabled);
    // Only stream where the native SSE path is covered by our tested parser.
    // Other Gemini chat models keep the reliable non-streaming path.
    const stream =
      conversation.vendor !== 'google' ||
      model.id === 'google/gemini-2.5-flash-lite';
    const requestId = typeof request.requestId === 'string' ? request.requestId : null;
    const onDelta =
      stream && requestId
        ? (delta) => {
            if (!event.sender.isDestroyed()) {
              event.sender.send('chat:delta', { requestId, ...delta });
            }
          }
        : null;

    // No store mutation happens until the provider succeeds. That keeps the
    // native replay history identical to the last committed request on failure.
    const result = await sendNative({
      vendor: conversation.vendor,
      apiKey,
      model,
      state: conversation.providerState,
      userText: text,
      options: { stream, thinking, onDelta },
    });
    const saved = sessionStore.commitTurn(conversation, {
      userText: text,
      result,
      usage: result.usage,
      costCredits: result.costCredits,
    });
    return {
      conversation: saved,
      summary: summary(saved),
      conversations: sessionStore.list(),
    };
  });

  register('app:showDataFolder', async () => {
    await shell.openPath(app.getPath('userData'));
    return true;
  });

  register('dsh:readArchive', async (file) => {
    if (typeof file !== 'string' || !file.endsWith('.json')) {
      throw new Error('无效的工具归档路径');
    }
    const root = path.resolve(app.getPath('userData'), 'dsh-home', 'tool-results');
    const resolved = path.resolve(file);
    if (path.dirname(resolved) !== root) throw new Error('只允许读取 Aster 隔离目录内的工具归档');
    const record = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    const text = (Array.isArray(record.content) ? record.content : [])
      .map((block) => (typeof block?.text === 'string' ? block.text : JSON.stringify(block)))
      .join('\n');
    return {
      tool: record.tool || '工具',
      createdAt: record.createdAt || null,
      text: text.slice(0, 200000),
      truncated: text.length > 200000,
    };
  });
}

function buildMenu() {
  const template = [
    {
      label: 'Aster',
      submenu: [
        { role: 'about', label: '关于 Aster' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏 Aster' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出 Aster' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '显示',
      submenu: [
        { role: 'togglefullscreen', label: '进入全屏幕' },
        ...(process.env.ASTER_DEVTOOLS === '1'
          ? [
              { type: 'separator' },
              { role: 'toggleDevTools', label: '开发者工具' },
            ]
          : []),
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { type: 'separator' },
        { role: 'front', label: '前置全部窗口' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  nativeTheme.themeSource = 'dark';
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 920,
    minHeight: 620,
    show: false,
    title: 'Aster',
    backgroundColor: '#1f1e1d',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 18, y: 18 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  if (process.env.ASTER_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(async () => {
    const dir = app.getPath('userData');
    settingsStore = new SettingsStore({ dir, safeStorage });
    sessionStore = new SessionStore({ dir });
    registerIpc();
    buildMenu();
    createWindow();
    uiControlServer = createUiControlServer({
      socketPath: path.join(dir, 'ui-control.sock'),
      evaluate: (expression) => mainWindow.webContents.executeJavaScript(expression, true),
    });
    try {
      await uiControlServer.start();
    } catch (error) {
      console.error(`Aster UI control socket failed: ${error.message}`);
    }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', () => {
    uiControlServer?.stop().catch(() => {});
    uiControlServer = null;
    if (dshRuntime) {
      const runtime = dshRuntime;
      dshRuntime = null;
      runtime.stop().catch(() => {});
    }
  });
}
