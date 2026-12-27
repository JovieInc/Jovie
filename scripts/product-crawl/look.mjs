import { appendFile, mkdir, mkdtemp } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { require as load } from 'tsx/cjs/api';
import fixture from '../../apps/web/lib/synthetic/crawl-content-fixture.json' with {
  type: 'json',
};
import { buildManifest } from '../artist-launch-contract.mjs';
import {
  createContextFactory,
  launchIdentifiedBrowser,
} from './browser-context.mjs';
import { createDirectFetch } from './direct-fetch.mjs';
import { loadSitemap } from './load-reuse.mjs';
import { finish } from './look-report.mjs';
import { live, origin, superseded } from './look-target.mjs';
import { checkLinks, visit, withinCap } from './look-visit.mjs';
import { CRAWL_DEFAULTS } from './receipt-producer.mjs';
import { matchRoute } from './sample-params.mjs';
import { createTrafficEvidence, markedUserAgent } from './traffic-evidence.mjs';

const out = process.env.GITHUB_ACTIONS
  ? 'staging-look'
  : await mkdtemp('staging-look-');
const deadlineEpochMs = Date.now() + 15 * 60000;
const evidence = createTrafficEvidence({
  origin,
  ...CRAWL_DEFAULTS,
  deadlineEpochMs,
});
const direct = createDirectFetch({ origin, evidence, deadlineEpochMs });
const rows = [];
const browsers = {};
let stopped = false;
async function stop(reason) {
  if (stopped) return;
  stopped = true;
  for (const row of rows) if (!row.done) row.problem ??= reason;
  console.log(reason);
  if (reason === 'superseded' && process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, 'superseded=true\n');
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      '## ' +
        reason +
        '\n' +
        rows
          .filter(r => r.problem)
          .map(r => '- Not looked at ' + r.key + '\n')
          .join('')
    );
  process.exit(1);
}
setTimeout(() => stop('15 minute cap'), 15 * 60000 - 1000).unref();
const target = process.env.LOOK_SHA
  ? {
      commitSha: process.env.LOOK_SHA,
      deploymentId: process.env.LOOK_DEPLOYMENT,
    }
  : await live(direct);
const sha = target.commitSha;
async function verify() {
  if (superseded(target, await live(direct))) await stop('superseded');
}
await verify();
process.env.TSX_TSCONFIG_PATH = 'apps/web/tsconfig.json';
const { MARKETING_EXACT_PUBLIC_ROUTE_TARGETS: targets } = load(
  '../../apps/web/data/marketing/routeManifest.ts',
  import.meta.url
);
const { paths, problem } = await loadSitemap(direct, {
  origin,
  hosts: new Set(['staging.jov.ie', 'jov.ie', 'www.jov.ie']),
  retry: evidence.retry,
  cookieHeader: '',
  startupProblem: null,
});
if (problem || !paths.length)
  await stop('Sitemap not looked at ' + (problem || 'empty'));
const routes = new Map(targets.map(t => [t.url, t.expectedPath]));
const pages = buildManifest()
  .inventory.filter(i => i.kind === 'page')
  .map(i => i.route);
for (const path of paths) {
  const route = matchRoute(path, pages);
  if (route && !route.startsWith('/[username]') && !routes.has(path))
    routes.set(path, path);
}
const fan = '/' + fixture.handle;
routes.set(fan, fan);
routes.set(fan + '/' + fixture.release.slug, fan + '/' + fixture.release.slug);
for (const [path, expected] of routes) {
  for (const [engine, width] of [
    ['chromium', 390],
    ['chromium', 1440],
    ['chromium', 2560],
    ['webkit', 390],
    ['webkit', 1440],
  ]) {
    const key = [path, engine, width].join(' ');
    rows.push({
      path,
      expected,
      engine,
      width,
      key,
      done: false,
      problem: null,
      shots: [],
      faults: [],
      origin,
      out,
      prefix: key.replaceAll('/', '_').replaceAll(' ', '-'),
    });
  }
}
console.log(sha, rows.length, 'planned');
if (process.env.GITHUB_ACTIONS) await mkdir(out);
console.log('Pictures in', out);
const factories = {};
for (const engine of ['chromium', 'webkit']) {
  const browser =
    engine === 'chromium'
      ? (await launchIdentifiedBrowser(chromium)).browser
      : await webkit.launch();
  browsers[engine] = browser;
  const deviceOptions = {};
  if (engine === 'webkit') {
    const probe = await browser.newPage();
    const userAgent = markedUserAgent(
      await probe.evaluate(() => navigator.userAgent)
    );
    await probe.context().close();
    for (const w of [390, 1440]) deviceOptions[w] = { userAgent };
  }
  factories[engine] = createContextFactory({
    browser,
    origin,
    evidence,
    deviceOptions,
    storageState: undefined,
    viewports: {
      390: { width: 390, height: 844 },
      1440: { width: 1440, height: 900 },
      2560: { width: 2560, height: 1440 },
    },
  });
}
const queue = rows.entries();
async function worker() {
  for (const [index, row] of queue) {
    if (!withinCap(index, row)) continue;
    if (index % 25 === 0) await verify();
    let context;
    try {
      context = await factories[row.engine]({
        viewport: row.width,
        identity: 'stranger',
      });
      Object.assign(row, await visit(await context.newPage(), row));
      row.done = true;
      console.log(index, row.key, row.shots.length, row.faults.length);
    } catch (error) {
      row.problem = error.message.split('\n')[0].slice(0, 100);
      console.log(index, row.key, row.problem);
    } finally {
      await context?.close().catch(() => {});
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
await Promise.all(Object.values(browsers).map(b => b.close()));
await checkLinks(rows, origin, direct);
await evidence.settle();
console.log(evidence.snapshot().admission);
await verify();
await finish(rows, sha, verify);
