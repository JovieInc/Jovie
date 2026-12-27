// Print the trial's results into the log: per-run totals, which tests differ, which stories differ.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
const root = process.argv[2];
const read = (dir, f) => existsSync(`${root}/${dir}/${f}`) ? readFileSync(`${root}/${dir}/${f}`, 'utf8').trim() : null;
const bl = existsSync(`${root}/out-blood`) ? 'out-blood' : '.';
const runs = {};
for (const dir of readdirSync(root).filter(d => /^out-.*-\d$/.test(d)).sort()) {
  const report = JSON.parse(read(dir, 'report.json') ?? 'null');
  const tests = {};
  const walk = (s, path) => {
    for (const spec of s.specs ?? []) for (const t of spec.tests) {
      const r = t.results.at(-1);
      tests[`${path} > ${spec.title}`] = { ok: r?.status === 'passed', status: r?.status ?? t.status, ms: r?.duration, error: (r?.error?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').slice(0, 260) };
    }
    for (const c of s.suites ?? []) walk(c, `${path} > ${c.title}`);
  };
  for (const s of report?.suites ?? []) walk(s, s.title);
  runs[dir] = tests;
  const count = k => Object.values(tests).filter(t => t.status === k).length;
  console.log('RUN', dir, 'version', read(dir, 'version'), 'ms', read(dir, 'ms'), 'mem', read(dir, 'mem.json'), 'tests', Object.keys(tests).length, 'passed', count('passed'), 'failed', count('failed'), 'timedOut', count('timedOut'), 'skipped', count('skipped'), 'testMs', Object.values(tests).reduce((a, t) => a + (t.ms ?? 0), 0));
}
const base = runs['out-playwright-clean-1'] ?? {}, faults = runs['out-playwright-faults-1'] ?? {};
for (const tool of ['flashwright', 'flashwright-strict', 'blood']) {
  const clean = runs[`out-${tool}-clean-1`] ?? {}, broken = runs[`out-${tool}-faults-1`] ?? {};
  for (const [name, t] of Object.entries(base)) {
    const o = clean[name];
    if (t.ok && !o?.ok) console.log('CLEANFAIL', tool, '|', name, '|', o?.ms, '|', o?.error);
  }
  const caught = Object.keys(base).filter(n => base[n].ok && !faults[n]?.ok);
  console.log('FAULTS', tool, 'playwright caught', caught.length, 'tool caught of those', caught.filter(n => clean[n]?.ok && !broken[n]?.ok).length, 'missed', caught.filter(n => broken[n]?.ok).join(' ; '));
}
const slow = Object.keys(base).filter(n => base[n].ok && runs['out-blood-clean-1']?.[n]?.ok).map(n => [n, base[n].ms, runs['out-blood-clean-1'][n].ms]).sort((a, b) => b[2] / b[1] - a[2] / a[1]);
console.log('BLOODSAME both passed', slow.length, 'chrome ms', slow.reduce((a, s) => a + s[1], 0), 'blood ms', slow.reduce((a, s) => a + s[2], 0));
for (const s of [...slow.slice(0, 12), ...slow.slice(-12)]) console.log('SPEED', ...s);
const blood = JSON.parse(read(bl, 'blood.json'));
console.log('MEM', read(bl, 'mem-blood.json'), read(bl, 'mem-chrome.json'));
for (const r of blood) if (r.bloodError || r.chromeError || !r.sameText || r.diff > 0.005) {
  console.log('STORY', JSON.stringify(r));
  if (r.diff > 0.005) {
    const [a, b] = await Promise.all(['chrome', 'blood'].map(k => sharp(`${root}/${bl}/${r.id}-${k}.png`).resize(640).toBuffer()));
    const both = await sharp({ create: { width: 1290, height: 400, channels: 3, background: '#f0f' } }).composite([{ input: a, left: 0, top: 0 }, { input: b, left: 650, top: 0 }]).jpeg({ quality: 70 }).toBuffer();
    console.log('IMG', r.id, both.toString('base64'));
  }
}
