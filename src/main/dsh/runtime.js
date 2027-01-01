const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const readline = require('node:readline');

const DEFAULT_DSH_BIN =
  '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';

let localDshBin = null;
try {
  localDshBin = require.resolve('@deepseek-ai/dsh/lib/bin.js');
  // In a packaged app the native/runtime dependencies are unpacked beside
  // app.asar; child processes need the real filesystem path.
  if (localDshBin.includes('app.asar') && !localDshBin.includes('app.asar.unpacked')) {
    localDshBin = localDshBin.replace('app.asar', 'app.asar.unpacked');
  }
} catch {}

function resolveDshBin(env = process.env) {
  return env.ASTER_DSH_BIN || localDshBin || DEFAULT_DSH_BIN;
}

function launchCommand(bin, extraArgs = []) {
  if (/\.(?:mjs|cjs|js)$/.test(bin)) {
    if (process.env.ASTER_NODE_BIN) {
      return { command: process.env.ASTER_NODE_BIN, args: [bin, ...extraArgs], env: {} };
    }
    if (process.versions.electron && /^(43\.0\.0|44\.0\.0|44\.7\.0|44\.11\.5|45\.0\.0-alpha\.6)$/.test(process.versions.electron)) {
      // Electron 44.11.5 is on DSH's fingerprint allowlist; its built-in Node
      // can run the local package without a system Node installation.
      return {
        command: process.execPath,
        args: [bin, ...extraArgs],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      };
    }
    // Unsupported Electron versions fall back to a real Node binary.
    return {
      command: 'node',
      args: [bin, ...extraArgs],
      env: {},
    };
  }
  return { command: bin, args: extraArgs, env: {} };
}

/**
 * One isolated, headless DSH SDK process. stdout is strictly newline-delimited
 * JSON-RPC; stderr is diagnostics only. The Desktop app is never launched.
 *
 * The DSH wire protocol has no per-session cancel; stop() closes the whole
 * runtime and a future session can be resumed by DSH's persisted session id.
 */
class DshRuntime extends EventEmitter {
  constructor(options = {}) {
    super();
    if (!options.dshHome) throw new Error('DshRuntime 需要隔离的 dshHome');
    this.cwd = options.cwd || options.dshHome;
    this.dshHome = options.dshHome;
    this.dshBin = options.dshBin || resolveDshBin(options.env || process.env);
    this.extraEnv = options.env || {};
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';
    this.initialized = null;
  }

  start() {
    if (this.proc) throw new Error('DSH 运行时已经启动');
    const launch = launchCommand(this.dshBin, ['--profile', 'sdk']);
    this.proc = spawn(launch.command, launch.args, {
      cwd: this.cwd,
      env: { ...process.env, ...launch.env, ...this.extraEnv, DSH_HOME: this.dshHome },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc.on('error', (error) => this.#failAll(error));
    this.proc.on('exit', (code, signal) => {
      this.emit('exit', { code, signal });
      this.#failAll(new Error(`DSH 运行时已退出（${code ?? signal ?? 'unknown'}）`));
      this.proc = null;
    });
    this.proc.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-16000);
      this.emit('stderr', chunk.toString());
    });
    const lines = readline.createInterface({ input: this.proc.stdout });
    lines.on('line', (line) => this.#onLine(line));
    this.on('exit', () => lines.close());
    return this;
  }

  #onLine(line) {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      this.emit('protocol-error', new Error(`DSH stdout 出现了非 JSON 行：${line.slice(0, 200)}`));
      return;
    }
    if (message.id != null) {
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      clearTimeout(waiter.timer);
      this.pending.delete(message.id);
      if (message.error) {
        const error = new Error(message.error.message || 'DSH 请求失败');
        error.code = message.error.code;
        waiter.reject(error);
      } else {
        waiter.resolve(message.result);
      }
      return;
    }
    if (message.method) {
      this.emit('notification', message.method, message.params || {});
      this.emit(message.method, message.params || {});
    }
  }

  #failAll(error) {
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.pending.clear();
  }

  request(method, params = {}, timeoutMs = 120000) {
    if (!this.proc || !this.proc.stdin.writable) {
      return Promise.reject(new Error('DSH 运行时尚未启动'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DSH 请求超时：${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  async initialize({ cwd = this.cwd, provider, model, maxTokens = 4096, ...rest } = {}) {
    if (this.initialized) return this.initialized;
    this.initialized = this.request('initialize', {
      cwd,
      provider,
      model,
      maxTokens,
      ...rest,
    });
    try {
      return await this.initialized;
    } catch (error) {
      this.initialized = null;
      throw error;
    }
  }

  query(sessionId, text, { timeZone = 'Asia/Shanghai', contentBlocks } = {}) {
    return this.request('session/query', {
      sessionId,
      contentBlocks: contentBlocks || [{ type: 'text', text }],
      timeZone,
    });
  }

  wait(sessionId, timeoutMs = 120000) {
    return this.request('session/wait', { sessionId }, timeoutMs);
  }

  async stop(graceMs = 3500) {
    const proc = this.proc;
    if (!proc) return;
    try {
      await this.request('shutdown', {}, 2500);
    } catch {}
    if (proc.exitCode == null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (proc.exitCode == null) proc.kill('SIGTERM');
          resolve();
        }, graceMs);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (proc.exitCode == null) proc.kill('SIGKILL');
  }
}

module.exports = { DshRuntime, resolveDshBin, launchCommand, DEFAULT_DSH_BIN };
