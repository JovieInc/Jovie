import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWebVitestFastArgs } from '../../../scripts/lib/ci-web-vitest-fast-args.mjs';
import { withLocalWorkerLimit } from './vitest-local-workers.mjs';

/** @param {string[]} args @param {NodeJS.ProcessEnv} [env] @returns {Promise<number>} */
function executeVitest(args, env = process.env) {
  return new Promise((finish, fail) => {
    const command = process.platform === 'win32' ? 'vitest.cmd' : 'vitest';
    const child = spawn(command, args, {
      stdio: 'inherit',
      env,
    });

    child.once('error', fail);
    child.once('exit', (code, signal) => {
      if (signal) {
        console.error(`Vitest exited from signal ${signal}.`);
        finish(1);
        return;
      }
      finish(code ?? 1);
    });
  });
}

/** @param {string[]} args @returns {Promise<number>} */
export async function runVitest(args) {
  const invocation = withLocalWorkerLimit(buildWebVitestFastArgs(args));
  if (process.env.VITEST_SOURCE_PREPARTITION === 'true') {
    const { runSourceShard } = await import('./vitest-source-shard.mjs');
    return runSourceShard(invocation, executeVitest);
  }
  return executeVitest(invocation);
}

const scriptPath = process.argv[1];
const modulePath = fileURLToPath(import.meta.url);

if (scriptPath && resolve(scriptPath) === modulePath) {
  runVitest(process.argv.slice(2))
    .then(code => {
      process.exitCode = code;
    })
    .catch(error => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
