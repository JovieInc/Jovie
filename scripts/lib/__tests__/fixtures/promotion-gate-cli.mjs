import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commissioned } from './golden-path-commissioning.mjs';

/** Runs the real gate CLI the way production-release.yml does. */
export function runJourneyGate(
  root,
  rangeDoc,
  docs,
  now,
  policy = commissioned
) {
  const dir = mkdtempSync(join(tmpdir(), 'promo-gate-'));
  writeFileSync(join(dir, 'range.json'), JSON.stringify(rangeDoc));
  writeFileSync(join(dir, 'commissioning.json'), JSON.stringify(policy));
  const args = [
    'scripts/promotion-journey-gate.mjs',
    '--range',
    join(dir, 'range.json'),
    '--commissioning-policy',
    join(dir, 'commissioning.json'),
  ];
  docs.forEach((d, i) => {
    const p = join(dir, `e${i}.json`);
    writeFileSync(p, typeof d === 'string' ? d : JSON.stringify(d));
    args.push('--evidence', p);
  });
  args.push('--now', now.toISOString());
  const r = spawnSync('node', args, { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: r.stdout };
}
