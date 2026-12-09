import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, open, readFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { captureStoryId } from '../../.github/scripts/pr-visual-story-capture.mjs';
import { reviewImage } from '../../apps/web/lib/agent-os/visual-defects/review-image.ts';
import capacity from '../../ops/registry/capacity.json' with { type: 'json' };
import { subscriptionVisionTransport } from '../vision/art-evaluator.mjs';

const LOCAL_ENV_KEYS = [
  'PATH',
  'HOME',
  'TMPDIR',
  'USER',
  'LOGNAME',
  'PNPM_HOME',
  'COREPACK_HOME',
  'XDG_CACHE_HOME',
  'PLAYWRIGHT_BROWSERS_PATH',
  'EYES_CHROMIUM_PATH',
];
const pickEnv = keys =>
  Object.fromEntries(
    keys
      .filter(key => process.env[key] !== undefined)
      .map(key => [key, process.env[key]])
  );
const CODEX_MAC =
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';

export function visionReviewer() {
  const model =
    process.env.EYES_MODEL ??
    `openai/${capacity.modelFamilies.families['openai:luna'].latest}`;
  if (!/^openai\/[a-z0-9.-]+$/.test(model))
    throw new Error('EYES_MODEL must name an OpenAI Codex subscription model');
  const bin =
    process.env.CODEX_BIN ??
    process.env.HERMES_CODEX_BIN ??
    (existsSync(CODEX_MAC) ? CODEX_MAC : 'codex');
  const env = pickEnv([
    ...LOCAL_ENV_KEYS,
    'CODEX_HOME',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
  ]);
  const auth = spawnSync(bin, ['login', 'status'], {
    env,
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (
    auth.status !== 0 ||
    !`${auth.stdout}\n${auth.stderr}`
      .split(/\r?\n/)
      .includes('Logged in using ChatGPT')
  )
    throw new Error('Codex ChatGPT subscription unavailable; no images sent');
  const transport = subscriptionVisionTransport({
    env,
    codexBin: bin,
    timeoutMs: 30_000,
    codexArgs: [
      '--ignore-user-config',
      '--disable',
      'plugins',
      '--disable',
      'remote_plugin',
      '--disable',
      'apps',
      '--ephemeral',
      '-c',
      'model_provider="openai"',
      '-c',
      'forced_login_method="chatgpt"',
      '-c',
      'approval_policy="never"',
      '-c',
      'model_reasoning_effort="low"',
    ],
  });
  return {
    model,
    review: (path, context) =>
      reviewImage(path, {
        model,
        context,
        strict: true,
        transport: request =>
          transport({ ...request, images: [...request.images] }),
      }),
  };
}

function localPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(error => {
        if (error) reject(error);
        else if (!address || typeof address === 'string')
          reject(new Error('Expected a TCP fixture server address'));
        else resolve(address.port);
      });
    });
  });
}

function acceptsConnections(port) {
  return new Promise(resolve => {
    const socket = connect(port, '127.0.0.1');
    const finish = ready => {
      socket.destroy();
      resolve(ready);
    };
    socket.setTimeout(1_000, () => finish(false));
    socket.once('error', () => finish(false));
    socket.once('connect', () => finish(true));
  });
}

async function launch(command, args, env, log) {
  const file = await open(log, 'w', 0o600);
  try {
    const child = spawn(command, args, {
      detached: true,
      env,
      stdio: ['ignore', file.fd, file.fd],
    });
    let exited = false;
    const done = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', code => {
        exited = true;
        if (code === 0) resolve();
        else
          reject(
            new Error(`${command} exited (${code ?? 'signal'}); see ${log}`)
          );
      });
    });
    done.catch(() => {});
    function stop() {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
    return {
      done,
      stop,
      get exited() {
        return exited;
      },
    };
  } finally {
    await file.close();
  }
}

function checkFixtureInputs() {
  const envFiles = ['', '.local', '.development', '.development.local'].flatMap(
    suffix => [`.env${suffix}`, `apps/web/.env${suffix}`]
  );
  if (envFiles.some(existsSync))
    throw new Error(
      'Run from a clean worktree without local .env files; only synthetic data is allowed'
    );
  if (process.env.GITHUB_ACTIONS)
    throw new Error(
      'Use --advisory in CI; local eyes capture never runs there'
    );
}

export async function capture(plan, dir) {
  checkFixtureInputs();
  const result = { captures: [], missing: [], errors: [] };
  const phases = [
    {
      routes: plan.routes.filter(route => !captureStoryId(route)),
      stories: [],
    },
    { routes: plan.routes.filter(captureStoryId), stories: plan.stories },
  ];
  for (const phase of phases) {
    if (!phase.routes.length && !phase.stories.length) continue;
    const batchDir = await mkdtemp(
      join(
        dir,
        phase.stories.length || phase.routes.some(captureStoryId)
          ? 'story-'
          : 'route-'
      )
    );
    try {
      const batch = await captureBatch({ ...plan, ...phase }, batchDir);
      result.captures.push(
        ...batch.captures.map(target => ({ ...target, batchDir }))
      );
      result.missing.push(...batch.missingStories);
    } catch (error) {
      result.errors.push(error.message);
      result.missing.push(...phase.routes, ...phase.stories);
    }
  }
  return result;
}

async function captureBatch(plan, dir) {
  const port = await localPort();
  const origin = `http://127.0.0.1:${port}`;
  const env = {
    ...pickEnv(LOCAL_ENV_KEYS),
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://127.0.0.1:1/noop',
    NEXT_TELEMETRY_DISABLED: '1',
    STORYBOOK_DISABLE_TELEMETRY: '1',
    NEXT_DISABLE_TOOLBAR: '1',
    NEXT_PUBLIC_AUTH_PROXY_DISABLED: '1',
    NEXT_PUBLIC_AUTH_MOCK: '1',
    NEXT_PUBLIC_E2E_MODE: '1',
    VERCEL_ENV: 'development',
    E2E_USE_TEST_AUTH_BYPASS: '1',
    E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH: '1',
    E2E_TEST_AUTH_PERSONA: 'creator-ready',
    E2E_CLERK_USER_ID: 'user_test',
    NEXT_PUBLIC_APP_URL: origin,
    BETTER_AUTH_URL: origin,
    NEXT_PUBLIC_BETTER_AUTH_URL: origin,
  };
  let web;
  let browser;
  try {
    if (plan.routes.some(route => !captureStoryId(route))) {
      web = await launch(
        'pnpm',
        [
          '--filter',
          '@jovie/web',
          'exec',
          'next',
          'dev',
          '--hostname',
          '127.0.0.1',
          '--port',
          String(port),
        ],
        env,
        join(dir, 'web.log')
      );
      const ready = (async () => {
        for (let attempt = 0; attempt < 30; attempt++) {
          if ((await acceptsConnections(port)) && !web.exited) return;
          await delay(1_000);
        }
        throw new Error(
          `Synthetic Next server did not start; see ${join(dir, 'web.log')}`
        );
      })();
      await Promise.race([
        ready,
        web.done.then(() => {
          throw new Error('Synthetic Next server stopped');
        }),
      ]);
    }
    browser = await launch(
      process.execPath,
      ['.github/scripts/pr-visual-review-capture.mjs'],
      {
        ...env,
        BASE_URL: origin,
        PR_VISUAL_HEAD_SHA: plan.head,
        PR_VISUAL_ROUTES: JSON.stringify(plan.routes),
        PR_VISUAL_STORY_FILES: JSON.stringify(plan.stories),
        PR_VISUAL_OUT: dir,
        PR_VISUAL_EYES: '1',
      },
      join(dir, 'capture.log')
    );
    await Promise.race([
      browser.done,
      delay(240_000, undefined, { ref: false }).then(() => {
        throw new Error(
          `Browser capture timed out; see ${join(dir, 'capture.log')}`
        );
      }),
    ]);
    return JSON.parse(await readFile(join(dir, 'eyes-captures.json'), 'utf8'));
  } finally {
    browser?.stop();
    web?.stop();
  }
}

export function screenshotPath(dir, path) {
  if (path !== basename(path) || !path.endsWith('.png'))
    throw new Error('Unexpected screenshot path');
  return join(dir, path);
}
