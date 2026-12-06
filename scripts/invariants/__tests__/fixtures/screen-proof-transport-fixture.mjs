import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTransportRetryDelaysForTests } from '../../screen-proof-resolver.mjs';

/**
 * Keep all three real transient-failure attempts without waiting 45 seconds.
 * The synchronous fixture owns its PATH, delay override and argument log;
 * production defaults are restored even when a caller assertion fails.
 * @param {(readArguments: () => string[]) => void} verify
 */
export function withRecordedTransportFailure(verify) {
  const root = mkdtempSync(join(tmpdir(), 'screen-resolver-catchall-'));
  const priorPath = process.env.PATH;
  try {
    const gh = join(root, 'gh');
    writeFileSync(
      gh,
      '#!/bin/sh\nprintf \'%s\\n\' "$@" >> "$0.attempts"\nexit 1\n'
    );
    chmodSync(gh, 0o755);
    process.env.PATH = `${root}:${priorPath}`;
    setTransportRetryDelaysForTests([0, 0, 0]);
    verify(() => readFileSync(`${gh}.attempts`, 'utf8').trimEnd().split('\n'));
  } finally {
    setTransportRetryDelaysForTests(null);
    if (priorPath === undefined) delete process.env.PATH;
    else process.env.PATH = priorPath;
    rmSync(root, { force: true, recursive: true });
  }
}
