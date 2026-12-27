import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startManagedDevServer } from './server';

// A stand-in for `doppler run -- pnpm run dev`: an outer process whose child
// is the server, which is the shape that used to be left running.
function fakeDoppler(status: number) {
  const dir = mkdtempSync(join(tmpdir(), 'overnight-qa-server-'));
  const pidFile = join(dir, 'server.pid');
  writeFileSync(
    join(dir, 'server.mjs'),
    `import { createServer } from 'node:http';
     import { writeFileSync } from 'node:fs';
     createServer((_, res) => { res.writeHead(${status}).end(); })
       .listen(Number(process.env.PORT), '127.0.0.1', () =>
         writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)));`
  );
  writeFileSync(
    join(dir, 'doppler'),
    `#!/bin/sh\n"${process.execPath}" "${dir}/server.mjs" &\nwait\n`
  );
  chmodSync(join(dir, 'doppler'), 0o755);
  vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH ?? ''}`);
  return { dir, pid: () => Number(readFileSync(pidFile, 'utf8')) };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

afterEach(() => vi.unstubAllEnvs());

describe('startManagedDevServer', () => {
  it('stops the server itself, not only the command that started it', async () => {
    const { dir, pid } = fakeDoppler(200);
    const server = await startManagedDevServer(dir);
    const serverPid = pid();
    expect(alive(serverPid)).toBe(true);
    await server.stop();
    await vi.waitFor(() => expect(alive(serverPid)).toBe(false));
  });
});
