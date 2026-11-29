/**
 * Reads the production site for the reviewer: a bounded set of plain GETs
 * (pages, the sitemap, the stylesheets those pages link), or the same set
 * from a saved snapshot directory so a run can be replayed offline.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inlineStyles, parseHtml, stylesheetHrefs } from './html.mjs';

const USER_AGENT =
  'JovieProdReviewer/1 (+https://jov.ie; post-deploy page review)';

function snapshotName(key) {
  return (
    key.replace(/^https?:\/\/[^/]+/, '').replace(/[^\w.-]+/g, '_') || '_root'
  );
}

/**
 * @typedef {{ status: number, url?: string, text: () => Promise<string> }} FetchedResponse
 * @typedef {(url: string, init: { redirect: 'follow', headers: Record<string, string>, signal: AbortSignal }) => Promise<FetchedResponse>} FetchLike
 */

/**
 * A fetcher that reads live production, optionally recording every response
 * into `recordDir`. Counts page loads against the budget.
 * @param {{ base?: string, recordDir?: string | null, timeoutMs?: number, fetchImpl?: FetchLike }} [options]
 */
export function liveFetcher({
  base,
  recordDir = null,
  timeoutMs = 20_000,
  fetchImpl = fetch,
} = {}) {
  const stats = { pageLoads: 0, assetLoads: 0, bytes: 0 };
  const get = async (pathOrUrl, { asset = false } = {}) => {
    const url = new URL(pathOrUrl, base).toString();
    if (asset) stats.assetLoads++;
    else stats.pageLoads++;
    const res = await fetchImpl(url, {
      redirect: 'follow',
      headers: {
        'user-agent': USER_AGENT,
        accept: asset ? 'text/css,*/*' : 'text/html,*/*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.text();
    stats.bytes += body.length;
    const record = { url, status: res.status, finalUrl: res.url || url, body };
    if (recordDir) {
      mkdirSync(recordDir, { recursive: true });
      writeFileSync(
        join(recordDir, `${snapshotName(url)}.json`),
        JSON.stringify(record)
      );
    }
    return record;
  };
  return { get, stats };
}

/** A fetcher that replays a snapshot directory written by liveFetcher. */
export function snapshotFetcher({ base, dir }) {
  const stats = { pageLoads: 0, assetLoads: 0, bytes: 0 };
  const get = async (pathOrUrl, { asset = false } = {}) => {
    const url = new URL(pathOrUrl, base).toString();
    if (asset) stats.assetLoads++;
    else stats.pageLoads++;
    const file = join(dir, `${snapshotName(url)}.json`);
    if (!existsSync(file))
      return { url, status: 0, finalUrl: url, body: '', missing: true };
    const record = JSON.parse(readFileSync(file, 'utf8'));
    stats.bytes += record.body.length;
    return record;
  };
  return { get, stats };
}

/** Paths under `prefixes` listed in a sitemap body. */
export function sitemapPaths(xml, base, prefixes) {
  const out = [];
  for (const m of String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    let path;
    try {
      const u = new URL(m[1]);
      if (u.origin !== new URL(base).origin) continue;
      path = u.pathname;
    } catch {
      continue;
    }
    if (prefixes.some(prefix => path.startsWith(prefix)) && !out.includes(path))
      out.push(path);
  }
  return out;
}

/**
 * Load every page the config names. Returns { pages, budget, errors }.
 * A page that cannot be read is kept with its error so a check can report it
 * instead of passing it silently.
 */
export async function loadSite(config, fetcher) {
  const errors = [];
  const routes = config.routes.map(r => ({ ...r }));
  let sitemapLoads = 0;
  if (config.discover) {
    try {
      const sitemap = await fetcher.get(config.discover.sitemap);
      sitemapLoads = 1;
      if (sitemap.status === 200) {
        const found = sitemapPaths(
          sitemap.body,
          config.base,
          config.discover.prefixes
        ).slice(0, config.discover.max);
        for (const path of found)
          if (!routes.some(r => r.path === path))
            routes.push({ path, kind: config.discover.kind, discovered: true });
      } else
        errors.push(
          `sitemap ${config.discover.sitemap} returned ${sitemap.status}`
        );
    } catch (error) {
      errors.push(`sitemap ${config.discover.sitemap}: ${error.message}`);
    }
  }
  const planned = [
    ...routes,
    ...config.probes.map(p => ({
      path: p.path,
      kind: 'not-found',
      why: p.why,
    })),
  ];
  const budget = config.maxPageLoads - sitemapLoads;
  const dropped = planned.slice(budget).map(r => r.path);
  if (dropped.length)
    errors.push(
      `page budget ${config.maxPageLoads} reached; not read: ${dropped.join(', ')}`
    );
  const pages = [];
  for (const route of planned.slice(0, budget)) {
    try {
      const res = await fetcher.get(route.path);
      if (res.missing) throw new Error('not in snapshot');
      const doc = parseHtml(res.body);
      pages.push({
        ...route,
        url: res.url,
        status: res.status,
        finalUrl: res.finalUrl,
        html: res.body,
        doc,
      });
    } catch (error) {
      pages.push({
        ...route,
        url: new URL(route.path, config.base).toString(),
        error: error.message,
      });
    }
  }
  // Stylesheets: shared across pages, fetched once each.
  const css = new Map();
  for (const page of pages) {
    if (!page.doc) continue;
    page.sheetHrefs = stylesheetHrefs(page.doc);
    for (const href of page.sheetHrefs) {
      if (css.has(href)) continue;
      try {
        const res = await fetcher.get(href, { asset: true });
        css.set(href, res.status === 200 ? res.body : null);
        if (res.status !== 200)
          errors.push(`stylesheet ${href} returned ${res.status}`);
      } catch (error) {
        css.set(href, null);
        errors.push(`stylesheet ${href}: ${error.message}`);
      }
    }
    page.sheets = [
      ...page.sheetHrefs.map(href => css.get(href) ?? ''),
      ...inlineStyles(page.doc),
    ];
  }
  return { pages, errors, routes: planned };
}
