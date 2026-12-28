import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  assertFreeSpace,
  frozenInstall,
  MIN_FREE_GIB,
} from '../../codex-cloud-setup.mjs';

/** @param {number} gib */
const disk = gib => () => ({ bavail: gib * 2 ** 18, bsize: 4096 });

it('lets a run start with enough free disk space', () => {
  expect(() => assertFreeSpace('/work', disk(MIN_FREE_GIB))).not.toThrow();
});

it('stops a run that would fill the disk, and says how much is free', () => {
  expect(() => assertFreeSpace('/work', disk(3))).toThrow(
    '3.0 GiB free at /work, and a run needs 10 GiB. Nothing was installed.'
  );
});

it('checks the disk before it runs the installer', () => {
  const missing = join(tmpdir(), 'jovie-no-such-checkout');
  expect(() => frozenInstall(missing, {})).toThrow(/statfs/);
  const root = mkdtempSync(join(tmpdir(), 'jovie-disk-'));
  try {
    writeFileSync(join(root, 'package.json'), '{}');
    // CI sizes its own disks, so it goes straight on to the pnpm pin.
    expect(() => frozenInstall(root, { CI: 'true' })).toThrow(/exact pnpm/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
