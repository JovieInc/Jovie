#!/usr/bin/env node
/**
 * Production page reviewer. Reads the public routes as production serves
 * them and prints one FAIL line per finding and one PASS line per green rule.
 *
 *   node scripts/prod-review/review.mjs                 # live https://jov.ie
 *   node scripts/prod-review/review.mjs --record DIR    # live, keep a snapshot
 *   node scripts/prod-review/review.mjs --snapshot DIR  # replay a snapshot
 *   ... --json report.json                              # machine report
 *
 * Exit 0 when every rule is green, 1 when any rule is red, 2 when the
 * reviewer could not read production at all. Plain GETs only; no scripts
 * run and no model is called.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  checkFooter,
  checkHeader,
  checkNotFound,
  RULES,
} from './checks-chrome.mjs';
import { checkClaims } from './checks-claims.mjs';
import { checkColors, checkContainer } from './checks-layout.mjs';
import { DEFAULT_ENV } from './css-parse.mjs';
import { loadPalettes } from './palette.mjs';
import { liveFetcher, loadSite, snapshotFetcher } from './site.mjs';

export { loadPalettes };

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HERE = new URL('./', import.meta.url);

export const CHECKS = Object.freeze([
  { rule: RULES.header, run: checkHeader },
  { rule: RULES.footer, run: checkFooter },
  { rule: RULES.container, run: checkContainer },
  { rule: RULES.notFound, run: checkNotFound },
  { rule: RULES.claims, run: checkClaims },
  { rule: RULES.colors, run: checkColors },
]);

export function loadConfig() {
  return JSON.parse(readFileSync(new URL('config.json', HERE), 'utf8'));
}

export function loadRegistry() {
  return JSON.parse(
    readFileSync(new URL('claims-registry.json', HERE), 'utf8')
  );
}

/**
 * @typedef {{ rule: string, url: string, message: string, claim?: string | null, evidence?: object[] }} Finding
 * @typedef {{ rule: string, title: string, findings: Finding[], checked: number, crashed?: boolean, expected?: number, proven?: string[], measuredPages?: string[], reference?: string }} CheckResult
 */

/**
 * Run every check over a loaded site. Pure apart from codebase reads.
 * @param {{ pages: object[] }} site
 * @param {{ config: any, registry: any, repoRoot?: string, palettes?: object, only?: string[] | null }} options
 * @returns {CheckResult[]}
 */
export function runChecks(
  site,
  {
    config,
    registry,
    repoRoot = REPO_ROOT,
    palettes = loadPalettes(repoRoot),
    only = null,
  }
) {
  const ctx = {
    config,
    registry,
    repoRoot,
    pages: site.pages,
    env: { ...DEFAULT_ENV, ...config.viewport },
    ...palettes,
  };
  const results = [];
  for (const check of CHECKS) {
    if (only && !only.includes(check.rule)) continue;
    try {
      results.push(check.run(ctx));
    } catch (error) {
      results.push({
        rule: check.rule,
        title: check.rule,
        checked: 0,
        findings: [
          {
            rule: check.rule,
            url: config.base,
            message: `reviewer error: ${error.message}`,
          },
        ],
        crashed: true,
      });
    }
  }
  return results;
}

export function formatResults(results, site) {
  const lines = [];
  for (const result of results) {
    if (!result.findings.length) {
      lines.push(`PASS ${result.rule} (${result.checked} page(s))`);
      continue;
    }
    for (const f of result.findings)
      lines.push(`FAIL ${result.rule} ${f.url} ${f.message}`);
  }
  for (const error of site.errors ?? []) lines.push(`WARN read ${error}`);
  return lines.join('\n');
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

async function main() {
  const config = loadConfig();
  const base = arg('--base') ?? config.base;
  config.base = base;
  const snapshot = arg('--snapshot');
  const fetcher = snapshot
    ? snapshotFetcher({ base, dir: snapshot })
    : liveFetcher({ base, recordDir: arg('--record') });
  const site = await loadSite(config, fetcher);
  const readable = site.pages.filter(p => p.doc && p.status === 200);
  if (!readable.length) {
    console.error(`prod-review: no production page could be read from ${base}`);
    for (const e of site.errors) console.error(`  ${e}`);
    process.exit(2);
  }
  const only = arg('--rules')?.split(',') ?? null;
  const results = runChecks(site, { config, registry: loadRegistry(), only });
  console.log(formatResults(results, site));
  const red = results.filter(r => r.findings.length);
  const summary = `prod-review: ${results.length - red.length}/${results.length} rules green; ${fetcher.stats.pageLoads} page loads, ${fetcher.stats.assetLoads} stylesheet loads, ${Math.round(fetcher.stats.bytes / 1024)} KiB`;
  console.log(summary);
  const out = arg('--json');
  if (out)
    writeFileSync(
      out,
      JSON.stringify(
        {
          schema: 'jovie-prod-review-report/v1',
          base,
          checkedAt: new Date().toISOString(),
          stats: fetcher.stats,
          errors: site.errors,
          results: results.map(r => ({
            ...r,
            findings: r.findings.map(f => ({ ...f })),
          })),
        },
        null,
        2
      )
    );
  process.exit(red.length ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error instanceof Error ? error.stack : error);
    process.exit(2);
  });
}
