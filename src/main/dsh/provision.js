const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveDshBin, launchCommand } = require('./runtime');

const PROVISION_VERSION = 5;
const DISABLED_ROWS = [
  'tool-plugin-manager', 'plugin-manager', 'tool-jobs', 'tool-goal', 'goal', 'goal-round-driver',
  'command-goal', 'tool-schedule', 'tool-web', 'tool-cordis', 'tool-todo', 'tool-ask-user', 'present',
  'tool-skill', 'tool-workflow', 'workflow-ptc', 'tool-fs-search', 'subagent', 'agent-team',
  'tool-agent-team', 'subagent-spawn-in-process', 'subagent-fork-in-process', 'tool-subagent-control',
  'tool-subagent', 'tool-subagent-fork', 'tool-document', 'workspace-dependencies', 'office-kit',
  'creation-recommendations', 'plugin-recommendations',
];

function run(command, args, { cwd, env, timeoutMs = 120000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`命令超时：${path.basename(command)}`));
    }, timeoutMs);
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${path.basename(command)} 退出 ${code}：${(stderr || stdout).slice(-800)}`));
    });
  });
}

const ROUTE_DEFS = {
  deepseek: { provider: 'aster-deepseek', displayName: 'DeepSeek (OhMyGPT)', api: 'openai-completions', baseURL: 'https://api.ohmygpt.com/v1', contextWindow: 1000000 },
  anthropic: { provider: 'aster-anthropic', displayName: 'Claude (OhMyGPT)', api: 'anthropic-messages', baseURL: 'https://api.ohmygpt.com', contextWindow: 200000 },
  google: { provider: 'aster-google', displayName: 'Gemini (OhMyGPT)', api: 'google-generative-ai', baseURL: 'https://api.ohmygpt.com/v1', contextWindow: 1000000 },
};
const FALLBACK_MODELS = [
  { key: 'deepseek/deepseek-v4.1-flash-1214', vendor: 'deepseek', pinnedModel: 'deepseek:deepseek/deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash', contextLength: 1000000 },
  { key: 'anthropic/claude-haiku-4-5', vendor: 'anthropic', pinnedModel: 'anthropic:anthropic/claude-haiku-4-5', name: 'Claude Haiku 4.5', contextLength: 200000 },
  { key: 'google/gemini-2.5-flash-lite', vendor: 'google', pinnedModel: 'google:google/gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash Lite', contextLength: 1000000 },
];

function desiredHomePatch(models = FALLBACK_MODELS) {
  const providers = {};
  for (const [vendor, def] of Object.entries(ROUTE_DEFS)) {
    providers[def.provider] = {
      displayName: def.displayName,
      api: def.api,
      baseURL: def.baseURL,
      apiKeyEnv: 'ASTER_API_KEY',
      models: [],
    };
  }
  for (const model of models || FALLBACK_MODELS) {
    const def = ROUTE_DEFS[model.vendor];
    if (!def || !model.pinnedModel) continue;
    providers[def.provider].models.push({
      id: model.pinnedModel,
      name: model.name || model.key,
      contextWindow: model.contextLength || def.contextWindow,
    });
  }
  return [
    { id: 'compaction-basic', config: { auto: false } },
    ...DISABLED_ROWS.map((id) => ({ id, disabled: true })),
    { id: 'llm-pi-ai', config: { providers } },
  ];
}

/**
 * Prepare Aster's private, headless DSH home once. Only code/packages are
 * reused from the installed runtime; no Desktop profile, session, memory or
 * credential directory is touched. The actual API key is passed later through
 * the child process environment, never written here.
 */
async function provisionDshHome({ dshHome, appRoot, dshBin, env = process.env, models }) {
  const catalog = Array.isArray(models) && models.length ? models : FALLBACK_MODELS;
  const modelsFingerprint = JSON.stringify(
    catalog.map((m) => [m.key, m.pinnedModel, m.name || '', m.contextLength || null, m.vendor]),
  );
  const marker = path.join(dshHome, '.aster-provisioned.json');
  try {
    const done = JSON.parse(fs.readFileSync(marker, 'utf8'));
    if (done.version === PROVISION_VERSION && done.modelsFingerprint === modelsFingerprint) {
      return { provisioned: true, reused: true };
    }
  } catch {}
  fs.mkdirSync(dshHome, { recursive: true, mode: 0o700 });
  const childEnv = { ...env, DSH_HOME: dshHome };
  const bin = dshBin || resolveDshBin(env);
  const runDsh = (args, extra = {}) => {
    const launch = launchCommand(bin, args);
    return run(launch.command, launch.args, {
      cwd: appRoot,
      env: { ...childEnv, ...launch.env },
      ...extra,
    });
  };
  const memoir = path.join(appRoot, 'vendor', 'dsh-memoir');
  const cacheSafe = path.join(appRoot, 'vendor', 'dsh-cache-safe-tool-result');
  const profileDir = path.join(dshHome, 'profiles', 'sdk');
  const profileModules = path.join(profileDir, 'node_modules');
  fs.mkdirSync(profileModules, { recursive: true, mode: 0o700 });
  // Write the shipped sdk composition plus our vendored plugin bundles directly;
  // no pnpm/plugin install command or global DSH installation is required.
  fs.writeFileSync(
    path.join(profileDir, 'package.json'),
    JSON.stringify({
      name: 'dsh-profile-sdk',
      private: true,
      dependencies: {},
      dsh: {
        profile: {
          bundles: [
            '@deepseek-ai/dsh-base',
            '@deepseek-ai/dsh-sdk-app',
            'dsh-memoir',
            'dsh-cache-safe-tool-result',
          ],
        },
      },
    }, null, 2),
    { mode: 0o600 },
  );
  for (const [name, source] of [
    ['dsh-memoir', memoir],
    ['dsh-cache-safe-tool-result', cacheSafe],
  ]) {
    const destination = path.join(profileModules, name);
    fs.rmSync(destination, { recursive: true, force: true });
    fs.symlinkSync(source, destination, process.platform === 'win32' ? 'junction' : 'dir');
  }
  fs.writeFileSync(
    path.join(profileDir, 'cordis.patch.yml'),
    `${JSON.stringify([
      { id: 'tool-result-pruner', disabled: true },
      {
        insert: [{
          id: 'cache-safe-tool-result',
          name: path.join(cacheSafe, 'src', 'both.js'),
          config: {
            firstPass: true,
            guardedPruner: true,
            thresholdChars: 8192,
            headChars: 4096,
            tailChars: 1024,
          },
        }],
      },
    ], null, 2)}\n`,
    { mode: 0o600 },
  );

  // Validate the manually composed profile through the actual local runtime.
  await runDsh(['--profile', 'sdk', '--dump-config'], { timeoutMs: 60000 });

  fs.writeFileSync(
    path.join(dshHome, 'cordis.patch.yml'),
    `${JSON.stringify(desiredHomePatch(catalog), null, 2)}\n`,
    { mode: 0o600 },
  );
  fs.writeFileSync(
    marker,
    JSON.stringify({ version: PROVISION_VERSION, dshHome, modelsFingerprint, createdAt: new Date().toISOString() }, null, 2),
    { mode: 0o600 },
  );
  return { provisioned: true, reused: false };
}

module.exports = { provisionDshHome, desiredHomePatch, DISABLED_ROWS, PROVISION_VERSION, run };
