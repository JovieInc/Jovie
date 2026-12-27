// Break 40 components that have stories, the same way every run.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const files = execFileSync('git', ['ls-files', 'apps/web/components/**/*.stories.tsx', 'packages/ui/**/*.stories.tsx'], { encoding: 'utf8' })
  .trim().split('\n').map(f => f.replace('.stories.tsx', '.tsx')).filter(existsSync);
const faults = [
  [/\bh-(\d+)\b/, (_, n) => `h-${Number(n) + 4}`],
  [/ && /, () => ' || '],
  [/ === /, () => ' !== '],
  [/\bpx-(\d+)\b/, (_, n) => `px-${Number(n) + 5}`],
  [/aria-label='([A-Z][^']+)'/, (_, t) => `aria-label='${t} zz'`],
];
const step = Math.max(1, Math.floor(files.length / 60));
let planted = 0;
for (let i = 0; i < files.length && planted < 40; i += step) {
  const source = readFileSync(files[i], 'utf8');
  for (let k = 0; k < faults.length; k++) {
    const [pattern, change] = faults[(planted + k) % faults.length];
    if (!pattern.test(source)) continue;
    writeFileSync(files[i], source.replace(pattern, change));
    console.log(files[i], String(pattern));
    planted++;
    break;
  }
}
if (planted < 40) throw new Error(`only ${planted} faults planted`);
