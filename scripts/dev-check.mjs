import { readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { releaseOwned, spawnOwned, stopOwned } from './lib/owned-process.mjs';

const web = fileURLToPath(new URL('../apps/web', import.meta.url));

async function call(port, name) {
  const response = await fetch(`http://127.0.0.1:${port}/_next/mcp`, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: {} },
    }),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const body = await response.text();
  const { result, error } = JSON.parse(
    body.match(/^data: (.+)$/m)?.[1] ?? body
  );
  if (error || result.isError)
    throw new Error(error?.message ?? result.content[0].text);
  const data = JSON.parse(result.content[0].text);
  if (data.error) {
    if (
      name === 'get_errors' &&
      data.error.startsWith('No browser sessions connected')
    ) {
      console.log('No browser connected. Skipping browser errors.');
      return null;
    }
    throw new Error(data.error);
  }
  return data;
}

export function lockedPort(root = web) {
  let info;
  try {
    info = JSON.parse(readFileSync(`${root}/.next/dev/lock`, 'utf8'));
    if (!(Number.isInteger(info.port) && info.port > 0 && info.pid > 0)) return;
    process.kill(info.pid, 0);
  } catch (error) {
    if (
      ['ENOENT', 'ESRCH'].includes(error.code) ||
      error instanceof SyntaxError
    )
      return;
    throw error;
  }
  return info.port;
}

export async function discover() {
  const port = lockedPort();
  if (!port) return;
  const { projectPath } = await call(port, 'get_project_metadata');
  if (realpathSync(projectPath) === web) return port;
}

export function browserErrors(data, route) {
  if (!data) return [];
  const errors = data.configErrors.map(e => e.message);
  for (const session of data.sessionErrors) {
    if (new URL(session.url, 'http://localhost').pathname !== route) continue;
    if (session.buildError) errors.push(session.buildError);
    for (const { message, stack } of session.runtimeErrors) {
      const frame = stack[0];
      errors.push(`${frame?.file ?? route}:${frame?.line ?? '?'} ${message}`);
    }
  }
  return errors;
}

// dev-fast requires a concrete port. Other worktrees may already own 3100.
export async function availablePort(preferred = 0) {
  const server = createServer();
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(preferred, () => resolve(undefined));
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No TCP port');
    return String(address.port);
  } catch (error) {
    if (preferred && error.code === 'EADDRINUSE') return availablePort();
    throw error;
  } finally {
    server.close();
  }
}

export async function waitForServer(child) {
  const deadline = Date.now() + 60_000;
  while (
    child.exitCode === null &&
    !child.signalCode &&
    Date.now() < deadline
  ) {
    const port = await discover();
    if (port) return port;
    await delay(250);
  }
  throw new Error('Next dev failed to start');
}

async function main() {
  const { values: options } = parseArgs({
    options: {
      keep: { type: 'boolean' },
      'if-running': { type: 'boolean' },
      route: { type: 'string' },
    },
  });
  let port = await discover();
  if (!port && options['if-running']) return;
  let child;
  try {
    if (!port) {
      child = spawnOwned(process.execPath, ['scripts/dev-fast.mjs'], {
        cwd: web,
        stdio: options.keep ? 'ignore' : 'inherit',
        env: {
          ...process.env,
          PORT: process.env.PORT || (await availablePort(3100)),
          NEXT_TELEMETRY_DISABLED: '1',
        },
      });
      port = await waitForServer(child);
    }
    const { issues } = await call(port, 'get_compilation_issues');
    const messages = issues.map(
      ({ filePath, source, title }) =>
        `${source?.filePath ?? filePath}:${source?.range?.start.line ?? '?'} ${title}`
    );
    if (options.route)
      messages.push(
        ...browserErrors(await call(port, 'get_errors'), options.route)
      );
    for (const message of messages) console.error(message);
    console.log(`dev:check on port ${port}: ${messages.length} issue(s)`);
    if (messages.length) process.exitCode = 1;
    if (child && options.keep) {
      console.log(`Stop with: kill -TERM -- -${child.pid}`);
      releaseOwned(child);
    }
  } finally {
    await stopOwned(child);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('dev:check:', error.message);
    process.exitCode = 1;
  });
}
