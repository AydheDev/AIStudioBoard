import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {join, resolve} from 'node:path';
import {sandboxArgs} from './runner-config.mjs';

const deadlineMs = 6000;

function stdio(source, profile, args) {
  const child = spawn(process.execPath, [
    ...sandboxArgs(profile), join(source, 'engine.mjs'), ...args,
  ], {
    cwd: profile,
    env: process.env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const messages = [];
  let notify;
  let stderr = '';
  let failure;
  const closed = new Promise(done => child.once('close', (code, signal) => {
    failure ??= Error(`Studio exited (${code ?? signal}). ${stderr}`);
    notify?.();
    done({code, signal});
  }));
  child.on('error', error => { failure = error; notify?.(); });
  child.stdin.on('error', error => { failure ??= error; notify?.(); });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-1500); });
  const lines = createInterface({input: child.stdout, crlfDelay: Infinity});
  lines.on('line', line => {
    try { messages.push(JSON.parse(line)); }
    catch (error) { failure = error; }
    notify?.();
  });
  function waitFor(match, from = 0) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => settle(reject, Error(`Timed out waiting for Studio output. ${stderr}`)), deadlineMs
      );
      function settle(callback, value) {
        clearTimeout(timer);
        notify = undefined;
        callback(value);
      }
      notify = () => {
        const found = messages.slice(from).find(match);
        if (found) settle(resolve, found);
        else if (failure) settle(reject, failure);
      };
      notify();
    });
  }
  function send(message) {
    child.stdin.write(JSON.stringify(message) + '\n');
  }
  return {
    send,
    waitFor,
    cursor: () => messages.length,
    async close() {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), deadlineMs);
      try { return await closed; }
      finally { clearTimeout(timer); }
    },
  };
}

export async function withEngine(source, profile, exercise) {
  const studio = stdio(source, profile, []);
  try {
    const initial = await studio.waitFor(message => message.type === 'board');
    if (initial.cli !== false || initial.guesthouse.length) throw Error('Expected disabled CLI and an empty guest list');
    const command = async (request, accepts) => {
      const cursor = studio.cursor();
      studio.send(request);
      return studio.waitFor(message => message.type === 'problem' || accepts(message), cursor);
    };
    return await exercise({initial, command, waitFor: studio.waitFor});
  } finally {
    const {code, signal} = await studio.close();
    if (code !== 0) throw Error(`Engine shutdown failed (${code ?? signal})`);
  }
}

export async function withMcp(source, profile, job, exercise) {
  if (resolve(process.env.STUDIO_BOARD_DATA) !== profile) throw Error('MCP profile mismatch');
  const studio = stdio(source, profile, ['--mcp', job]);
  let nextId = 0;
  async function request(method, params = {}) {
    const id = ++nextId;
    studio.send({jsonrpc: '2.0', id, method, params});
    const message = await studio.waitFor(value => value.id === id);
    if (message.error) throw Error(`${method}: ${message.error.message}`);
    return message.result;
  }
  try {
    const handshake = await request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: {name: 'sb01-scripted-client', version: '1.0.0'},
    });
    if (handshake.serverInfo.name !== 'studio-link' || handshake.serverInfo.version !== '0.8.2') {
      throw Error('Unexpected Studio MCP server identity');
    }
    studio.send({jsonrpc: '2.0', method: 'notifications/initialized'});
    return await exercise({
      names: async () => (await request('tools/list')).tools.map(tool => tool.name),
      call: async (name, args = {}) => {
        const result = await request('tools/call', {name, arguments: args});
        const body = result.content[0].text;
        return result.isError ? {error: body} : {value: JSON.parse(body)};
      },
    });
  } finally {
    const {code, signal} = await studio.close();
    if (code !== 0) throw Error(`MCP shutdown failed (${code ?? signal})`);
  }
}
