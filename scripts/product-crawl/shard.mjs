import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mergeProducerScopes } from './measurement-scope.mjs';
// Split the product crawl across parallel jobs and put the pieces back
// together. Each shard discovers and samples exactly as a full crawl does,
// then loads only the routes that hash to it, so a route's viewports and
// identities stay in one shard. merge-receipts.mjs combines the shard
// receipts into the one receipt ready-gate.mjs judges.
import { overlayWalkSummary } from './overlay-walk.mjs';
import { productReady, rankFindings, routeCoverage } from './ready-gate.mjs';
import { mergeTrafficEvidence } from './traffic-evidence.mjs';

/** "2/4" -> { index: 2, count: 4 }. Empty means the whole crawl (1/1). */
export function parseShard(spec = '') {
  if (!spec) return { index: 1, count: 1 };
  const m = /^(\d+)\/(\d+)$/.exec(spec.trim());
  const index = Number(m?.[1]);
  const count = Number(m?.[2]);
  if (!m || count < 1 || index < 1 || index > count)
    throw new Error(`--shard must look like 2/4, got "${spec}"`);
  return { index, count };
}

/** Stable 1-based shard for a route (FNV-1a over the route string). */
export function shardOf(route, count) {
  let h = 0x811c9dc5;
  for (let i = 0; i < route.length; i += 1) {
    h ^= route.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % count) + 1;
}

export const inShard = (route, { index, count }) =>
  count === 1 || shardOf(route, count) === index;

const sum = (xs, f) => xs.reduce((n, x) => n + (f(x) || 0), 0);

/**
 * One receipt from every shard's receipt. Refuses a set that is not one
 * whole crawl of one build, since a partial set must never read as complete.
 * @param {any[]} receipts
 */
export function mergeReceipts(receipts) {
  if (!receipts.length) throw new Error('no shard receipts to merge');
  const count = receipts[0].shard?.count ?? 1;
  const got = receipts.map(r => r.shard?.index ?? 1).sort((a, b) => a - b);
  const want = Array.from({ length: count }, (_, i) => i + 1);
  if (
    receipts.some(r => (r.shard?.count ?? 1) !== count) ||
    got.join() !== want.join()
  )
    throw new Error(
      `shard receipts ${got.join(',')} are not one whole crawl of ${count}`
    );
  for (const key of ['origin', 'sha'])
    if (new Set(receipts.map(r => r[key] ?? null)).size > 1)
      throw new Error(`shard receipts disagree on ${key}`);
  const [first] = receipts;
  const uncovered = new Map();
  for (const u of receipts.flatMap(r => r.uncovered ?? []))
    uncovered.set(`${u.route}\n${u.reason}`, u);
  const loadsLeft = sum(receipts, r => r.outOfTime?.loadsLeft);
  const resamplesLeft = sum(receipts, r => r.outOfTime?.resamplesLeft);
  return {
    schema: first.schema,
    origin: first.origin,
    sha: first.sha ?? null,
    at: receipts.map(r => r.at).sort()[0],
    shards: count,
    signedIn: receipts.every(r => r.signedIn),
    producerScope: mergeProducerScopes(receipts),
    ...(receipts.some(r => r.publicAdoption?.count)
      ? {
          publicAdoption: {
            count: sum(receipts, r => r.publicAdoption?.count),
          },
        }
      : {}),
    // A shard that lost its sign-in crawled its routes only as a stranger.
    // The gate fails on these, as it fails a whole crawl that never signed in.
    strangerOnlyShards: receipts
      .filter(r => !r.signedIn)
      .map(r => r.shard?.index ?? 1)
      .sort((a, b) => a - b),
    routes: [...new Set(receipts.flatMap(r => r.routes ?? []))].sort(),
    samples: first.samples,
    sitemapProblem:
      receipts.find(r => r.sitemapProblem)?.sitemapProblem ?? null,
    uncovered: [...uncovered.values()],
    closedInProduction: first.closedInProduction,
    outOfTime: loadsLeft || resamplesLeft ? { loadsLeft, resamplesLeft } : null,
    overlayWalks: {
      walks: receipts.flatMap(r => r.overlayWalks?.walks ?? []),
      left: sum(receipts, r => r.overlayWalks?.left),
      ...(receipts.some(r => r.overlayWalks?.skipped)
        ? { skipped: receipts.flatMap(r => r.overlayWalks?.skipped ?? []) }
        : {}),
    },
    measurementReuses: sum(receipts, r => r.measurementReuses),
    ...(receipts.some(r => r.traffic)
      ? { traffic: mergeTrafficEvidence(receipts) }
      : {}),
    pages: receipts.flatMap(r => r.pages ?? []),
  };
}

/** The summary.md lines for a receipt and its verdict. */
export function summaryLines(receipt, verdict) {
  const { pages, uncovered, routes } = receipt;
  const byKind = {};
  for (const f of verdict.findings) byKind[f.kind] = (byKind[f.kind] ?? 0) + 1;
  // COV-02: a pass must not hide what the crawl never saw.
  const cov = routeCoverage(receipt);
  const gap = kind => cov.notCovered.filter(n => n.kind === kind).length;
  const other = cov.notCovered.filter(
    n => !['needs-admin', 'no-sample', 'redirected'].includes(n.kind)
  ).length;
  const shots = pages.filter(p => p.screenshot).length;
  return [
    `## Product crawl: ${verdict.ready ? 'ready' : 'not ready'}`,
    '',
    `${routes.length} page routes; ${pages.filter(p => p.identity === 'stranger').length} page observations as a stranger, ${pages.filter(p => p.identity === 'signed-in').length} signed in; ${uncovered.filter(u => !u.accepted).length} routes uncovered, ${uncovered.filter(u => u.accepted).length} reviewed exceptions; ${pages.filter(p => p.authGated).length} loads hit the sign-in wall.${receipt.shards > 1 ? ` Crawled in ${receipt.shards} parallel shards.` : ''}`,
    '',
    `Coverage: ${cov.covered.length} routes covered, ${cov.redirectedAsExpected.length} redirected as expected, ${cov.accepted.length} reviewed exceptions, ${cov.notCovered.length} not covered (${gap('needs-admin')} need an admin identity, ${gap('no-sample')} no sample, ${gap('redirected')} redirected elsewhere, ${other} other).`,
    '',
    `${shots} signed-in screenshots (desktop and phone) in the product-crawl-screens artifacts.`,
    '',
    overlayWalkSummary(
      receipt.overlayWalks ?? { walks: [], left: 0 },
      receipt.signedIn
    ),
    `${receipt.measurementReuses ?? 0} cold measurements reused within this crawl.`,
    ...(receipt.traffic ? [trafficSummary(receipt.traffic)] : []),
    '',
    `Not ready because: ${verdict.reasons.join('; ') || 'nothing'}`,
    '',
    `Findings by kind: ${
      Object.entries(byKind)
        .map(([k, n]) => `${k} ${n}`)
        .join(', ') || 'none'
    }`,
    '',
    ...(cov.notCovered.length
      ? [
          '',
          `### Not covered (${cov.notCovered.length})`,
          '',
          '| route | kind | reason |',
          '| --- | --- | --- |',
          ...cov.notCovered
            .slice(0, 80)
            .map(
              n =>
                `| ${n.route} | ${n.kind} | ${n.reason.replaceAll('|', '/').replaceAll('\n', ' ')} |`
            ),
        ]
      : []),
    ...Object.keys(byKind).flatMap(kind => {
      const rows = rankFindings(verdict.findings).filter(f => f.kind === kind);
      return [
        '',
        `### ${kind} (${rows.length})`,
        '',
        '| route | viewport | detail |',
        '| --- | --- | --- |',
        ...rows
          .slice(0, 25)
          .map(
            f =>
              `| ${f.route} | ${f.viewport} | ${f.detail.replaceAll('|', '/').replaceAll('\n', ' ')} |`
          ),
      ];
    }),
  ];
}

function trafficSummary(t) {
  const o = t.observed;
  return `Observed request attempts ${o.attempted}: pages ${o.pages}, assets ${o.assets}, other ${o.other}; redirects ${o.redirects}, explicit retries ${t.admission.explicitRetries}, failures ${o.failures}. Available response sizes: body ${o.responseBodyBytes} B, headers ${o.responseHeaderBytes} B (${o.requestsWithSizes} sized, ${o.requestsWithoutSizes} unknown). Includes logical service-worker deliveries; this is not a wire total. Admission: ${t.admission.admitted}/${t.admission.maxInterceptedRequests} page network hops/direct fetches, ${t.admission.blocked} blocked, ${t.admission.visitsNotStarted} visits not started; ${t.admission.pageIntervalMs} ms per-shard page spacing. Worker/browser-process admission is incomplete; automatic service-worker update counts/bytes and browser retries are unknown. Absolute all-network cap: false. Estimated cost and billed usage: unknown.`;
}

export async function writeCrawlReceipt(receipt, out) {
  const { pages, overlayWalks = { walks: [] } } = receipt;
  const verdict = productReady(receipt);
  await mkdir(out, { recursive: true });
  await writeFile(join(out, 'receipt.json'), JSON.stringify(receipt, null, 1));
  await writeFile(join(out, 'verdict.json'), JSON.stringify(verdict, null, 1));

  const lines = summaryLines(receipt, verdict);
  await writeFile(join(out, 'summary.md'), lines.join('\n'));
  console.log(lines.join('\n'));
  for (const f of rankFindings(verdict.findings))
    console.log(`crawl-finding ${JSON.stringify(f)}`);
  for (const p of pages.filter(x => !x.error && !x.authGated))
    console.log(
      `crawl-page ${JSON.stringify({ route: p.route, url: p.url, identity: p.identity, viewport: p.viewport, status: p.status, cls: p.cls, lcpMs: p.lcpMs, longestTaskMs: p.longestTaskMs, loadMs: p.loadMs })}`
    );
  for (const w of overlayWalks.walks)
    console.log(
      `crawl-walk ${JSON.stringify({ route: w.route, url: w.url, identity: w.identity, rail: w.rail, opened: w.opened, steps: w.steps?.length, orphaned: w.steps?.filter(s => s.orphans).length, error: w.error })}`
    );
}
