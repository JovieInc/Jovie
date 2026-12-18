import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  acquireLease,
  foreignUnsaved,
  readLease,
  releaseLease,
} from './loop-state.mjs';
import { CANONICAL_PEN, saveLive, signatures } from './pen-bridge.mjs';
import { ownsLease } from './writer-identity.mjs';
export function leaseCommand(argv, holder, leasePath, arg, report) {
  const [cmd, sub] = argv;
  if (cmd === 'lease') {
    if (sub === 'acquire')
      return report(
        acquireLease(leasePath, {
          holder,
          scope: arg(argv, 'scope', 'proposal-frames'),
          token: arg(argv, 'token', randomUUID()),
        }),
        r => (r.ok ? 0 : 3)
      );
    if (sub === 'release')
      return report(
        { released: releaseLease(leasePath, holder, arg(argv, 'token')) },
        r => (r.released ? 0 : 3)
      );
    return report(readLease(leasePath), () => 0);
  }
  if (cmd === 'save') {
    const lease = readLease(leasePath);
    if (
      !ownsLease(lease, holder, arg(argv, 'token')) ||
      !(Date.parse(lease.expiresAt) > Date.now())
    )
      return report(
        {
          saved: false,
          reason: 'caller does not hold the writer lease',
          lease,
        },
        () => 3
      );
    const scratch = mkdtempSync(join(tmpdir(), 'pen-disk-'));
    const disk = join(scratch, 'disk.lib.pen');
    copyFileSync(CANONICAL_PEN, disk);
    const foreign = foreignUnsaved(
      signatures(),
      signatures({ inFile: disk, outFile: join(scratch, 'out.pen') }),
      new Set((arg(argv, 'touched', '') || '').split(',').filter(Boolean))
    );
    if (foreign.length)
      return report(
        {
          saved: false,
          reason: 'unsaved changes owned by another writer',
          foreign,
        },
        () => 3
      );
    return report(saveLive({ statFile: () => statSync(CANONICAL_PEN) }), r =>
      r.persisted ? 0 : 1
    );
  }
}
