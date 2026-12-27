// One log line per test, so results are readable without the artifact.
import { readFileSync } from 'node:fs';
const dir = process.argv[2];
const get = f => { try { return readFileSync(`${dir}/${f}`, 'utf8').trim(); } catch { return null; } };
const tag = process.argv[3];
console.log('TOTAL', tag, get('version'), get('ms'), get('mem.json'));
const walk = (s, path) => {
  for (const spec of s.specs ?? []) for (const t of spec.tests) {
    const r = t.results.at(-1);
    console.log('TEST', tag, JSON.stringify([`${path} > ${spec.title}`, r?.status ?? 'none', r?.duration ?? 0, (r?.error?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').slice(0, 300)]));
  }
  for (const c of s.suites ?? []) walk(c, `${path} > ${c.title}`);
};
for (const s of JSON.parse(get('report.json')).suites) walk(s, s.title);
