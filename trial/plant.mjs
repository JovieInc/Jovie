// Break one line in each component whose stories the screen tests open, the same way every run.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
const entries = JSON.parse(readFileSync(process.argv[2], 'utf8')).entries;
const specs = execFileSync('git', ['ls-files', 'apps/web/tests/e2e/storybook-*.spec.ts'], { encoding: 'utf8' }).trim().split('\n').map(f => readFileSync(f, 'utf8')).join('\n');
const stories = new Set(Object.values(entries).filter(e => specs.includes(e.id) || specs.includes(`${e.id.split('--')[0]}--`)).map(e => resolve('apps/web', e.importPath)));
const files = new Set();
for (const story of [...stories].sort()) {
  if (!existsSync(story)) continue;
  const own = story.replace(/\.stories\.tsx$/, '.tsx');
  if (existsSync(own)) { files.add(own); continue; }
  for (const [, path] of readFileSync(story, 'utf8').matchAll(/from '(\.[^']+)'/g)) {
    const file = join(dirname(story), `${path}.tsx`);
    if (existsSync(file)) { files.add(file); break; }
  }
}
const faults = [
  [/\bh-(\d+)\b/, (_, n) => `h-${Number(n) + 4}`],
  [/ && /, () => ' || '],
  [/ === /, () => ' !== '],
  [/\bpx-(\d+)\b/, (_, n) => `px-${Number(n) + 5}`],
  [/aria-label='([A-Z][^']+)'/, (_, t) => `aria-label='${t} zz'`],
];
let planted = 0;
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  // Past the imports and types, so the change lands in what renders.
  const from = Math.max(0, source.search(/\n(export )?(default )?(function|const) [A-Z]/));
  for (let k = 0; k < faults.length; k++) {
    const [pattern, change] = faults[(planted + k) % faults.length];
    if (!pattern.test(source.slice(from))) continue;
    writeFileSync(file, source.slice(0, from) + source.slice(from).replace(pattern, change));
    console.log('PLANTED', file.replace(process.cwd(), ''), String(pattern));
    planted++;
    break;
  }
}
console.log('PLANTED TOTAL', planted, 'of', files.size, 'components');
if (planted < 30) throw new Error(`only ${planted} faults planted`);
