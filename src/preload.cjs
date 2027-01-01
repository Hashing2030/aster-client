const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, ...args) {
  const response = await ipcRenderer.invoke(channel, ...args);
  if (!response || response.ok !== true) {
    throw new Error(response?.error?.message || '操作失败');
  }
  return response.data;
}

contextBridge.exposeInMainWorld('aster', {
  bootstrap: () => call('app:bootstrap'),
  updateSettings: (patch) => call('settings:update', patch),
  saveKey: (key) => call('settings:saveKey', key),
  clearKey: () => call('settings:clearKey'),
  listModels: (options = {}) => call('models:list', options),
  listSessions: () => call('sessions:list'),
  getSession: (id) => call('sessions:get', id),
  pinSession: (id, pinned) => call('sessions:pin', id, pinned),
  deleteSession: (id) => call('sessions:delete', id),
  chooseWorkspace: () => call('workspace:choose'),
  sendMessage: (request) => call('chat:send', request),
  onChatDelta: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('chat:delta', listener);
  },
  showDataFolder: () => call('app:showDataFolder'),
  readToolArchive: (file) => call('dsh:readArchive', file),
});
