import { writeSync } from 'node:fs';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openServerLogDescriptors,
  startManagedDevServer,
} from '../../scripts/overnight-qa/server';

const tempDirs: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    tempDirs
      .splice(0)
      .map(directory => rm(directory, { recursive: true, force: true }))
  );
});

describe('overnight-qa server log descriptors', () => {
  it('opens append-mode file descriptors for direct child stdio', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'overnight-qa-server-'));
    tempDirs.push(tempDir);

    const logs = openServerLogDescriptors(
      join(tempDir, 'dev-server.stdout.log'),
      join(tempDir, 'dev-server.stderr.log')
    );

    writeSync(logs.stdoutFd, 'ready\n');
    writeSync(logs.stderrFd, 'warn\n');
    logs.close();
    logs.close();

    await expect(
      readFile(join(tempDir, 'dev-server.stdout.log'), 'utf8')
    ).resolves.toBe('ready\n');
    await expect(
      readFile(join(tempDir, 'dev-server.stderr.log'), 'utf8')
    ).resolves.toBe('warn\n');
  });
});

describe('startManagedDevServer', () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it('stops the server itself, not only the command that started it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'overnight-qa-server-'));
    tempDirs.push(dir);
    const pidFile = join(dir, 'server.pid');
    // Stands in for `doppler run -- pnpm run dev`: an outer command whose
    // child is the server, which is the shape that used to be left running.
    await writeFile(
      join(dir, 'server.mjs'),
      `import { createServer } from 'node:http';
       import { writeFileSync } from 'node:fs';
       createServer((_, res) => res.end())
         .listen(Number(process.env.PORT), '127.0.0.1', () =>
           writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)));`
    );
    const doppler = join(dir, 'doppler');
    await writeFile(
      doppler,
      `#!/bin/sh\n"${process.execPath}" "${dir}/server.mjs" &\nwait\n`
    );
    await chmod(doppler, 0o755);
    vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH ?? ''}`);

    const server = await startManagedDevServer(dir);
    const pid = Number(await readFile(pidFile, 'utf8'));
    expect(alive(pid)).toBe(true);
    await server.stop();
    await vi.waitFor(() => expect(alive(pid)).toBe(false));
  });
});
