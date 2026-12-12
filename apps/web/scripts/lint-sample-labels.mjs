#!/usr/bin/env node
/** Informational marketing copy lint. Pass --strict to fail on findings. */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_ROOTS = [
  'app/(home)',
  'app/(marketing)',
  'components/marketing',
  'components/site',
  'components/features/home',
  'components/features/pricing',
  'components/homepage',
  'data',
  'lib/billing/public-pricing-features.ts',
  'lib/entitlements/registry.ts',
];

// These literals supply the real homepage search, which calls /api/profile/search.
const LIVE_LOOKUP_COPY = new Map([
  ['components/homepage/HomepageNameSearch.tsx', "action = 'Find me'"],
  ['data/homepageLaunchCopy.ts', "action: 'Find me'"],
  ['data/marketing/landingPageGrammar.ts', "primaryAction: 'Find me'"],
]);

const CTA_TEXT =
  /<(button|Button|a|Link)\b[^>]*>([^{}]*?)<\/\1\s*>|\b(?:action|primaryAction|submitLabel|label|ctaLabel)\s*(?:[:=]\s*\{?\s*)(['"`])([^'"\x60\r\n]*)\3/gi;
const LOOKUP_COPY =
  /\b(?:find me|working lookup|live lookup|placeholder(?: (?:cta|action|button))?)\b/i;
const SAMPLE_LABEL = /\b(?:example|sample|demo only)\b/i;
const UNQUALIFIED_RELEASE_EMAIL =
  /\b(?:release notifications \(email to your audience\)|automat(?:ic|ed)(?:ally)? (?:release (?:emails?|notifications?)|email(?:s)? (?:your|to your) (?:fans|audience)\b))(?![^\r\n'"\x60<]*\bopt(?:ed)?[ -]in\b)/gi;

function collect(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
    .filter(
      file =>
        /\.tsx?$/.test(file) &&
        !/\.(?:test|spec|stories)\.|[/\\]__(?:tests|fixtures)__[/\\]/.test(file)
    );
}

export function collectSampleLabelSources(webRoot) {
  return SCAN_ROOTS.flatMap(path => {
    try {
      const root = join(webRoot, path);
      if (path.endsWith('.ts')) {
        readFileSync(root);
        return [root];
      }
      return collect(root).filter(
        file =>
          path !== 'data' ||
          /^(?:homepage[^/]*\.ts|marketing[^/]*\.ts|marketing\/)/.test(
            relative(root, file).replaceAll('\\', '/')
          )
      );
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [];
    }
  }).sort();
}

function* findings(file, source) {
  for (const match of source.matchAll(CTA_TEXT)) {
    const copy = (match[2] ?? match[4]).replace(/<[^>]*>/g, ' ').trim();
    if (
      LOOKUP_COPY.test(copy) &&
      !SAMPLE_LABEL.test(copy) &&
      match[0] !== LIVE_LOOKUP_COPY.get(file)
    ) {
      yield { index: match.index, rule: 'unlabeled-sample-cta' };
    }
  }
  if (/pricing|^lib\/entitlements\/registry\.ts$/i.test(file)) {
    for (const match of source.matchAll(UNQUALIFIED_RELEASE_EMAIL)) {
      yield { index: match.index, rule: 'unqualified-release-email' };
    }
  }
}

export function lintSampleLabels({
  args = [],
  webRoot = WEB_ROOT,
  log = () => {},
  error = console.error,
} = {}) {
  const hits = collectSampleLabelSources(webRoot).flatMap(path => {
    const file = relative(webRoot, path).replaceAll('\\', '/');
    const source = readFileSync(path, 'utf8');
    return [...findings(file, source)].map(({ index, rule }) => ({
      file,
      line: source.slice(0, index).split('\n').length,
      rule,
    }));
  });

  if (args.includes('--json')) {
    log(JSON.stringify({ hits }));
  } else {
    log(`[shadow] sample-label copy lint: ${hits.length} finding(s)`);
    for (const { file, line, rule } of hits) {
      log(
        `  ${file}:${line} ${rule}: ${rule === 'unlabeled-sample-cta' ? 'Label the example in the action or remove the mock.' : 'Distinguish fan opt-in from release email delivery.'}`
      );
    }
  }

  if (args.includes('--strict') && hits.length > 0) {
    error(`lint-sample-labels: --strict failed with ${hits.length} finding(s)`);
    return { code: 1 };
  }
  return { code: 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = lintSampleLabels({
    args: process.argv.slice(2),
    log: console.log,
  }).code;
}
