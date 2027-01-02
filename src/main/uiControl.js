const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

/**
 * Private, per-user Unix-socket bridge for scripts:
 *   {"method":"tree"} / {"method":"state"} / {"method":"invoke","action":"...","args":{...}}
 * The socket lives inside Aster's userData with mode 0600 and never listens on TCP.
 */
function createUiControlServer({ socketPath, evaluate }) {
  let server = null;
  const sockets = new Set();

  async function dispatch(request) {
    if (!request || typeof request !== 'object') throw new Error('无效的控制请求');
    if (request.method === 'tree') return evaluate('window.__ASTER_UI__.getTree()');
    if (request.method === 'state') return evaluate('window.__ASTER_UI__.getState()');
    if (request.method === 'invoke') {
      if (typeof request.action !== 'string' || !request.action) throw new Error('invoke 需要 action');
      const args = request.args === undefined ? {} : request.args;
      const js = `window.__ASTER_UI__.invoke(${JSON.stringify(request.action)}, ${JSON.stringify(args)})`;
      return evaluate(js);
    }
    throw new Error(`未知的控制方法：${String(request.method)}`);
  }

  function start() {
    if (server) return Promise.resolve();
    fs.mkdirSync(path.dirname(socketPath), { recursive: true, mode: 0o700 });
    try {
      const stat = fs.lstatSync(socketPath);
      if (!stat.isSocket()) throw new Error(`控制路径已存在且不是 socket：${socketPath}`);
      fs.unlinkSync(socketPath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return new Promise((resolve, reject) => {
      server = net.createServer((socket) => {
        sockets.add(socket);
        socket.setEncoding('utf8');
        socket.on('close', () => sockets.delete(socket));
        socket.on('error', () => {});
        let buffer = '';
        let chain = Promise.resolve();
        socket.on('data', (chunk) => {
          buffer += chunk;
          let newline;
          while ((newline = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (!line) continue;
            chain = chain.then(async () => {
              let response;
              try {
                const result = await dispatch(JSON.parse(line));
                response = { ok: true, result: result === undefined ? null : result };
              } catch (error) {
                response = { ok: false, error: error?.message || String(error) };
              }
              if (!socket.destroyed && socket.writable) socket.write(`${JSON.stringify(response)}\n`);
            });
          }
        });
      });
      server.once('error', reject);
      server.listen(socketPath, () => {
        try {
          fs.chmodSync(socketPath, 0o600);
        } catch {}
        resolve();
      });
    });
  }

  function stop() {
    for (const socket of sockets) socket.destroy();
    sockets.clear();
    if (!server) return Promise.resolve();
    const current = server;
    server = null;
    return new Promise((resolve) => {
      current.close(() => {
        try {
          if (fs.lstatSync(socketPath).isSocket()) fs.unlinkSync(socketPath);
        } catch {}
        resolve();
      });
    });
  }

  return { start, stop, dispatch, socketPath };
}

module.exports = { createUiControlServer };
