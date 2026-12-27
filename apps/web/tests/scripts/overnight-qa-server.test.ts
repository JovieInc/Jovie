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

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Puts a stand-in for `command` first on PATH: an outer command whose child is
 * the server, which is the shape that used to be left running. Any other use
 * of the command succeeds at once.
 */
async function stubServerCommand(command: string, serverArgument: string) {
  const dir = await mkdtemp(join(tmpdir(), 'overnight-qa-server-'));
  tempDirs.push(dir);
  const pidFile = join(dir, 'server.pid');
  await writeFile(
    join(dir, 'server.mjs'),
    `import { createServer } from 'node:http';
     import { writeFileSync } from 'node:fs';
     createServer((_, res) => res.end())
       .listen(Number(process.env.PORT), () =>
         writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)));`
  );
  const stub = join(dir, command);
  await writeFile(
    stub,
    `#!/bin/sh
case " $* " in *" ${serverArgument} "*) ;; *) exit 0 ;; esac
"${process.execPath}" "${dir}/server.mjs" &
wait
`
  );
  await chmod(stub, 0o755);
  vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH ?? ''}`);
  return {
    dir,
    serverPid: async () => Number(await readFile(pidFile, 'utf8')),
  };
}

describe('startManagedDevServer', () => {
  it('stops the server itself, not only the command that started it', async () => {
    const { dir, serverPid } = await stubServerCommand('doppler', 'dev');
    const server = await startManagedDevServer(dir);
    const pid = await serverPid();
    expect(alive(pid)).toBe(true);
    await server.stop();
    await vi.waitFor(() => expect(alive(pid)).toBe(false));
  });
});

describe('admin-green-loop', () => {
  it('leaves no server behind once its goals have run', async () => {
    const { serverPid } = await stubServerCommand(
      'pnpm',
      'dev:local:playwright'
    );
    vi.stubEnv('ADMIN_GREEN_PORT', '3910');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const exitCode = process.exitCode;
    try {
      await import('../../scripts/admin-green-loop'); // runs on import
      const pid = await vi.waitFor(serverPid, { timeout: 10_000 });
      await vi.waitFor(() => expect(process.exitCode).toBe(0), {
        timeout: 10_000,
      });
      await vi.waitFor(() => expect(alive(pid)).toBe(false), {
        timeout: 10_000,
      });
    } finally {
      process.exitCode = exitCode;
      vi.restoreAllMocks();
    }
  }, 40_000);
});
