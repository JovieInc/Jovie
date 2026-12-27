import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { bridge } from './bridge.mjs';

export function localPage(input) {
  const url = new URL(input);
  if (
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !url.port ||
    url.username ||
    url.password ||
    url.port === '9222'
  ) {
    throw new Error('Use a signed-out local fixture URL with an explicit port');
  }
  url.hostname = '127.0.0.1';
  return url;
}

export async function blood(url, args, run) {
  const hosted =
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.RUNNER_ENVIRONMENT === 'github-hosted';
  if (hostname() !== 'gem' && !hosted) throw new Error('unsupported-host');
  const require = createRequire(import.meta.url);
  const pkg = createRequire(
    require.resolve('@context-dot-dev/blood-browser/package.json')
  );
  const name = '@context-dot-dev/blood-browser-linux-x64';
  if (pkg(`${name}/package.json`).version !== '0.1.10')
    throw new Error('version');
  const binary = pkg.resolve(`${name}/bin/blood-browser`);
  const dir = mkdtempSync(join(tmpdir(), 'agent-browser-'));
  const servers = [];
  let child;
  try {
    if (url)
      servers.push(
        await bridge(join(dir, 'site'), {
          host: '127.0.0.1',
          port: Number(url.port),
        })
      );
    let endpoint;
    if (args[0] === 'serve') {
      const cdp = await bridge(
        { host: '127.0.0.1', port: 0 },
        join(dir, 'cdp')
      );
      servers.push(cdp);
      endpoint = `http://127.0.0.1:${cdp.address().port}`;
    }
    child = spawn(
      '/usr/bin/bwrap',
      [
        '--unshare-all',
        '--die-with-parent',
        '--new-session',
        '--ro-bind',
        '/usr',
        '/usr',
        '--symlink',
        'usr/lib',
        'lib',
        '--symlink',
        'usr/lib64',
        'lib64',
        '--ro-bind',
        '/etc/fonts',
        '/etc/fonts',
        '--proc',
        '/proc',
        '--dev',
        '/dev',
        '--tmpfs',
        '/tmp',
        '--bind',
        dir,
        '/pipes',
        '--ro-bind',
        binary,
        '/blood',
        '--ro-bind',
        join(import.meta.dirname, 'bridge.mjs'),
        '/bridge.mjs',
        '--ro-bind',
        process.execPath,
        '/node',
        '--chdir',
        '/tmp',
        '/node',
        '/bridge.mjs',
        url?.port ?? '0',
        ...args,
      ],
      {
        env: { HOME: '/tmp', PATH: '/usr/bin' },
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
    return await Promise.race([
      run(child, endpoint),
      new Promise((_, reject) => child.once('error', reject)),
    ]);
  } finally {
    child?.kill('SIGKILL');
    for (const server of servers) server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

export function report(data) {
  console.error(JSON.stringify({ ...data, ms: Math.round(performance.now()) }));
}
