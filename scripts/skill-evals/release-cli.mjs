import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { green, proxyPass } from './proxy.mjs';
import {
  fleet,
  inventory,
  rank,
  releaseModels,
  runRelease,
} from './release.mjs';

const [privateRoot, base, head, adapter] = process.argv.slice(2);
const file = name => join(privateRoot, 'skill-evals', name);
const usage = JSON.parse(readFileSync(file('usage.json'), 'utf8'));
const history = readFileSync(file('history.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line));
const skills = fleet(privateRoot);
function publish() {
  const rows = rank(skills, usage, history);
  writeFileSync(
    file('inventory.json'),
    `${JSON.stringify(inventory(rows), null, 2)}\n`
  );
  return rows;
}
const rows = publish();
const models = releaseModels(base, head);
if (adapter === '--proxy') {
  for (const model of models) {
    if (
      !history.some(
        record =>
          record.head === head &&
          record.model === model &&
          record.status === 'exact-pending'
      )
    )
      save({ model, status: 'exact-pending' });
  }
  if (models.length) {
    try {
      const receipts = await proxyPass({
        rows,
        head,
        file: file('history.jsonl'),
        limit: 378,
        previous: history,
      });
      if (receipts.some(row => !green(row))) process.exitCode = 1;
    } finally {
      history.splice(
        0,
        history.length,
        ...readFileSync(file('history.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
      );
      publish();
    }
  }
}
const transport =
  adapter === '--proxy'
    ? null
    : adapter === '--unfunded'
      ? { reserve: async () => null }
      : adapter
        ? (await import(pathToFileURL(resolve(adapter)).href)).default
        : null;
if (adapter && adapter !== '--proxy' && !transport)
  throw new Error('Missing transport');
function save(record) {
  const event = { head, ...record };
  appendFileSync(file('history.jsonl'), `${JSON.stringify(event)}\n`);
  history.push(event);
  publish();
}
for (const model of adapter === '--proxy' ? [] : models) {
  const done = history.filter(
    row =>
      row.head === head &&
      row.model === model &&
      !row.proxy &&
      row.status === 'executed'
  );
  const remaining = rows.filter(
    row =>
      !done.some(entry => entry.repo === row.repo && entry.skill === row.name)
  );
  if (!remaining.length) continue;
  const result = await runRelease({
    rows: remaining,
    model,
    history,
    transport,
    save,
    now: () => new Date().toISOString(),
  });
  console.log(
    JSON.stringify({ base, head, skills: remaining.length, ...result })
  );
  if (result.status === 'blocked') {
    process.exitCode = 1;
    break;
  }
}
