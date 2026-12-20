import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { green, proxyPass } from './proxy.mjs';
import { fleet, rank } from './release.mjs';

const [root, head, file] = process.argv.slice(2);
const usage = JSON.parse(
  readFileSync(join(root, 'skill-evals/usage.json'), 'utf8')
);
const rows = rank(fleet(root), usage, []).sort(
  (a, b) =>
    Number(b.name === 'frontend-skill') - Number(a.name === 'frontend-skill')
);
if (rows[0]?.name !== 'frontend-skill' || !head || !file)
  throw new Error('Expected private catalog, head and journal path');
const previous = existsSync(file)
  ? readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line))
  : [];
const receipts = await proxyPass({ rows, head, file, limit: 378, previous });
const red = receipts.filter(row => !green(row)).map(row => row.skill);
console.log(JSON.stringify({ skills: receipts.length, red }));
if (red.length) process.exitCode = 1;
