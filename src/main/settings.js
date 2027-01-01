const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = Object.freeze({
  displayName: '朋友',
  sidebarCollapsed: false,
  selectedModelKey: null,
  lastWorkspace: null,
  chatMode: 'direct',
  helperEnabled: false,
});

function writePrivateFile(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

class SettingsStore {
  constructor({ dir, safeStorage, env = process.env }) {
    this.dir = dir;
    this.safeStorage = safeStorage;
    this.env = env;
    this.settingsPath = path.join(dir, 'settings.json');
    this.keyPath = path.join(dir, 'credentials.bin');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.settings = this.#load();
    this.cachedKey = undefined;
  }

  #load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
      return { ...DEFAULTS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    } catch {
      return { ...DEFAULTS };
    }
  }

  #save() {
    writePrivateFile(this.settingsPath, JSON.stringify(this.settings, null, 2));
  }

  getApiKey() {
    if (typeof this.env.ASTER_API_KEY === 'string' && this.env.ASTER_API_KEY.trim()) {
      return this.env.ASTER_API_KEY.trim();
    }
    if (this.cachedKey !== undefined) return this.cachedKey;
    try {
      if (!fs.existsSync(this.keyPath)) return null;
      if (!this.safeStorage?.isEncryptionAvailable?.()) return null;
      const encrypted = fs.readFileSync(this.keyPath);
      const decrypted = this.safeStorage.decryptString(encrypted);
      this.cachedKey = decrypted || null;
      return this.cachedKey;
    } catch {
      return null;
    }
  }

  hasKey() {
    return Boolean(this.getApiKey());
  }

  keySource() {
    if (this.env.ASTER_API_KEY?.trim()) return 'env';
    return this.getApiKey() ? 'keychain' : null;
  }

  getPublicSettings() {
    const { displayName, sidebarCollapsed, selectedModelKey, lastWorkspace, chatMode, helperEnabled } =
      this.settings;
    return {
      displayName,
      sidebarCollapsed: Boolean(sidebarCollapsed),
      selectedModelKey: selectedModelKey || null,
      lastWorkspace: lastWorkspace || null,
      chatMode: chatMode === 'dsh' ? 'dsh' : 'direct',
      helperEnabled: chatMode === 'dsh' && Boolean(helperEnabled),
      hasKey: this.hasKey(),
      keySource: this.keySource(),
    };
  }

  update(patch = {}) {
    const next = { ...this.settings };
    if (typeof patch.displayName === 'string') {
      const name = patch.displayName.trim().slice(0, 24);
      if (name) next.displayName = name;
    }
    if (typeof patch.sidebarCollapsed === 'boolean') {
      next.sidebarCollapsed = patch.sidebarCollapsed;
    }
    if (patch.selectedModelKey === null || typeof patch.selectedModelKey === 'string') {
      next.selectedModelKey = patch.selectedModelKey;
    }
    if (patch.lastWorkspace === null || typeof patch.lastWorkspace === 'string') {
      next.lastWorkspace = patch.lastWorkspace;
    }
    if (patch.chatMode === 'direct' || patch.chatMode === 'dsh') {
      next.chatMode = patch.chatMode;
      if (patch.chatMode === 'direct') next.helperEnabled = false;
    }
    if (typeof patch.helperEnabled === 'boolean') {
      next.helperEnabled = next.chatMode === 'dsh' && patch.helperEnabled;
    }
    this.settings = next;
    this.#save();
    return this.getPublicSettings();
  }

  setApiKey(value) {
    const key = String(value || '').trim();
    if (!key) throw new Error('请输入 OhMyGPT 密钥');
    if (!this.safeStorage?.isEncryptionAvailable?.()) {
      throw new Error('系统安全存储当前不可用，无法保存密钥');
    }
    const encrypted = this.safeStorage.encryptString(key);
    writePrivateFile(this.keyPath, encrypted);
    this.cachedKey = key;
    return this.getPublicSettings();
  }

  clearApiKey() {
    this.cachedKey = null;
    try {
      fs.unlinkSync(this.keyPath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return this.getPublicSettings();
  }
}

module.exports = { SettingsStore, DEFAULTS, writePrivateFile };
