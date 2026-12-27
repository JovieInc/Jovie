import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const sharp = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
)('sharp');
const baseline = new URL('./look-baseline.jsonl', import.meta.url);

// One record per viewport. Keep URL-derived element details out of git.
// The full selector and matching picture are in the run summary.
export function fingerprint(id) {
  const [path, engine, width, rule, ...element] = id.split(' ');
  return [
    path,
    engine,
    width,
    rule,
    createHash('sha256').update(element.join(' ')).digest('hex').slice(0, 16),
  ].join(' ');
}

export function encode(ids) {
  const groups = new Map();
  for (const id of [...ids].sort()) {
    const [path, engine, width, rule, hash] = id.split(' ');
    const key = [path, engine, width].join(' ');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(rule + ' ' + hash);
  }
  return [...groups].map(row => JSON.stringify(row) + '\n').join('');
}

export function decode(content) {
  return content
    .split('\n')
    .filter(Boolean)
    .flatMap(line => {
      const [key, items] = JSON.parse(line);
      return items.map(item => key + ' ' + item);
    });
}

export function ratchet(before, seen, complete) {
  const actual = new Set(seen);
  const allowed = new Set(before);
  return {
    fresh: [...actual].filter(id => !allowed.has(id)),
    remaining: before.filter(id => !complete || actual.has(id)),
  };
}

export async function difference(a, b) {
  if (!a || !b) return 1;
  const read = file =>
    sharp(file)
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
  const [left, right] = await Promise.all([read(a), read(b)]);
  if (
    left.info.width !== right.info.width ||
    left.info.height !== right.info.height
  )
    return 1;
  let changed = 0;
  for (let i = 0; i < left.data.length; i += 3) {
    if (
      Math.abs(left.data[i] - right.data[i]) > 12 ||
      Math.abs(left.data[i + 1] - right.data[i + 1]) > 12 ||
      Math.abs(left.data[i + 2] - right.data[i + 2]) > 12
    )
      changed++;
  }
  return changed / (left.info.width * left.info.height);
}

export async function changes(rows, dir) {
  if (!existsSync(dir)) return ['No previous complete look.'];
  const previous = new Set(await readdir(dir));
  const scores = new Map();
  for (const row of rows) {
    if (!row.done) continue;
    const names = new Set([
      ...row.shots.map(s => s.file),
      ...[...previous].filter(name => name.startsWith(row.prefix + '-')),
    ]);
    for (const name of names) {
      const score = await difference(
        previous.has(name) && join(dir, name),
        row.shots.some(s => s.file === name) && join(row.out, name)
      );
      if (score > (scores.get(row.path)?.score || 0))
        scores.set(row.path, { score, name });
    }
  }
  return [...scores]
    .sort((a, b) => b[1].score - a[1].score)
    .map(
      ([path, { score, name }]) =>
        path + ' ' + (100 * score).toFixed(3) + '% ' + name
    );
}

export function findings(rows) {
  const found = new Map();
  for (const row of rows) {
    if (!row.done) continue;
    for (const { rule, element, y } of row.faults) {
      const picture = row.shots.findLast(s => s.y <= y + 1) || row.shots[0];
      found.set(row.key + ' ' + rule + ' ' + element, picture.file);
    }
  }
  return found;
}

export async function finish(rows, sha, verify) {
  const missed = rows.filter(row => row.problem || !row.done);
  const complete = missed.length === 0;
  const found = findings(rows);
  const before = decode(await readFile(baseline, 'utf8'));
  const byId = new Map([...found.keys()].map(id => [fingerprint(id), id]));
  const { fresh, remaining } = ratchet(before, byId.keys(), complete);
  const changed = await changes(rows, 'previous');
  await verify();
  if (process.argv.includes('--write') && complete) {
    await writeFile(baseline, encode(remaining));
  }
  const lines = [
    '## Staging look ' + sha,
    rows.filter(r => r.done).length +
      '/' +
      rows.length +
      ' photographed, ' +
      found.size +
      (found.size === 1 ? ' fault, ' : ' faults, ') +
      fresh.length +
      ' new, ' +
      (before.length - remaining.length) +
      ' resolved.',
    ...(before.length > remaining.length
      ? [
          'Remove resolved entries with `node scripts/product-crawl/look.mjs --write`.',
        ]
      : []),
    '### Not looked at',
    ...missed.map(r => '    ' + r.key + ' ' + r.problem),
    '### Changed pages by worst screen',
    ...changed.map(s => '    ' + s),
    '### Faults',
    ...[...fresh, ...remaining.filter(id => byId.has(id))].map(
      id =>
        '    ' +
        (fresh.includes(id) ? 'NEW ' : 'known ') +
        byId.get(id) +
        ' ' +
        found.get(byId.get(id))
    ),
  ];
  const summary = lines.join('\n') + '\n';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.slice(0, 950000));
  if (process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, 'complete=' + complete + '\n');
  if (fresh.length) process.exitCode = 1;
}
