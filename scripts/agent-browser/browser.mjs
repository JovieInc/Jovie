import { spawn, spawnSync } from 'node:child_process';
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
  const container = `jovie-blood-${process.pid}`;
  const env = { HOME: '/tmp', PATH: '/usr/bin' };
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
      const address = cdp.address();
      if (!address || typeof address === 'string')
        throw new Error('cdp-address');
      endpoint = `http://127.0.0.1:${address.port}`;
    }
    const sandbox = hosted
      ? [
          'run',
          '--rm',
          '--name',
          container,
          '--network=none',
          '--read-only',
          '--cap-drop=ALL',
          '--security-opt=no-new-privileges',
          '--user',
          `${process.getuid()}:${process.getgid()}`,
          '--tmpfs',
          '/tmp:rw,nosuid,nodev',
          '--workdir',
          '/tmp',
          '--env',
          'HOME=/tmp',
          '--env',
          'PATH=/usr/bin',
          '-v',
          '/usr:/usr:ro',
          '-v',
          '/lib:/lib:ro',
          '-v',
          '/lib64:/lib64:ro',
          '-v',
          '/etc/fonts:/etc/fonts:ro',
          '-v',
          `${dir}:/pipes:rw`,
          '-v',
          `${binary}:/blood:ro`,
          '-v',
          `${join(import.meta.dirname, 'bridge.mjs')}:/bridge.mjs:ro`,
          '-v',
          `${process.execPath}:/node:ro`,
          '--pull=never',
          'jovie-browser-empty:local',
        ]
      : [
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
        ];
    child = spawn(
      hosted ? '/usr/bin/docker' : '/usr/bin/bwrap',
      [...sandbox, '/node', '/bridge.mjs', url?.port ?? '0', ...args],
      {
        env,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
    return await Promise.race([
      run(child, endpoint),
      new Promise((_, reject) => child.once('error', reject)),
    ]);
  } finally {
    if (hosted && child?.exitCode === null)
      spawnSync('/usr/bin/docker', ['rm', '-f', container], {
        env,
        timeout: 5000,
        stdio: 'ignore',
      });
    child?.kill('SIGKILL');
    for (const server of servers) server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

export function report(data) {
  console.error(JSON.stringify({ ...data, ms: Math.round(performance.now()) }));
}
