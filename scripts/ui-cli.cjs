#!/usr/bin/env node

const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const USAGE = `Usage:
  node scripts/ui-cli.cjs tree
  node scripts/ui-cli.cjs state
  node scripts/ui-cli.cjs invoke <action> [args-json]

Examples:
  npm run ui:tree
  npm run ui:state
  npm run ui:invoke -- newChat
  npm run ui:invoke -- selectModel '{"key":"anthropic/claude-haiku-4-5"}'

Connection:
  By default connects to <Aster userData>/ui-control.sock.
  Override with --socket <path> or ASTER_UI_SOCKET, or set ASTER_USER_DATA.
`;

function defaultSocketPath() {
  if (process.env.ASTER_UI_SOCKET) return path.resolve(process.env.ASTER_UI_SOCKET);
  const userData =
    process.env.ASTER_USER_DATA ||
    (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support', 'Aster')
      : process.platform === 'win32'
        ? path.join(process.env.APPDATA || os.homedir(), 'Aster')
        : path.join(os.homedir(), '.config', 'Aster'));
  return path.join(userData, 'ui-control.sock');
}

function parseArguments(argv) {
  const args = [...argv];
  let socket = null;
  while (args.length && ['--socket', '--compact', '--help', '-h'].includes(args[0])) {
    const flag = args.shift();
    if (flag === '--socket') {
      socket = args.shift();
      if (!socket) throw new Error('--socket 需要路径');
    } else if (flag === '--compact') {
      // output formatting is decided below from the original argv
    } else {
      return { help: true };
    }
  }
  const compact = argv.includes('--compact');
  const [command, ...rest] = args;
  if (command === 'tree') return { socket, compact, request: { method: 'tree' } };
  if (command === 'state') return { socket, compact, request: { method: 'state' } };
  if (command === 'invoke') {
    if (!rest[0]) throw new Error('invoke 需要 action 名称');
    let payload = {};
    if (rest[1] !== undefined) {
      try {
        payload = JSON.parse(rest[1]);
      } catch {
        throw new Error('args-json 不是有效 JSON');
      }
    }
    return { socket, compact, request: { method: 'invoke', action: rest[0], args: payload } };
  }
  return { help: true };
}

function requestSocket(socketPath, request, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    let buffer = '';
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn(value);
    };
    const timer = setTimeout(
      () => finish(reject, new Error('Aster UI 控制通道响应超时')),
      timeoutMs,
    );
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify(request)}\n`));
    socket.on('data', (chunk) => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      try {
        const response = JSON.parse(buffer.slice(0, newline));
        if (response.ok) finish(resolve, response.result);
        else finish(reject, new Error(response.error || 'Aster UI 控制请求失败'));
      } catch (error) {
        finish(reject, new Error(`Aster UI 控制响应无效：${error.message}`));
      }
    });
    socket.on('error', (error) => {
      if (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') {
        finish(
          reject,
          new Error(
            `找不到运行中的 Aster 控制通道（${socketPath}）。请确认 Aster 正在运行；如果正在运行旧版本，请重启到包含 ui-control 的版本。`,
          ),
        );
      } else {
        finish(reject, error);
      }
    });
    socket.on('end', () => {
      if (!settled) finish(reject, new Error('Aster UI 控制连接提前关闭'));
    });
  });
}

async function main() {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed.help) {
    process.stdout.write(USAGE);
    return;
  }
  const socketPath = parsed.socket ? path.resolve(parsed.socket) : defaultSocketPath();
  const result = await requestSocket(socketPath, parsed.request);
  process.stdout.write(`${JSON.stringify(result ?? null, null, parsed.compact ? 0 : 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`Error: ${error.message || String(error)}\n`);
  process.exitCode = 1;
});
