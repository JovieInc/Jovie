#!/usr/bin/env node
/**
 * node scripts/metric-owners-guard.mjs [--check]        fail on a new metric recomputation
 * node scripts/metric-owners-guard.mjs --write-baseline lower the baseline to today's counts (never raises it)
 * node scripts/metric-owners-guard.mjs --base-ref REF   also reject baseline growth relative to REF
 *
 * Every company metric has ONE computing module, declared in canon/metrics.json
 * (JOV-16610). This ratchet scans tracked source files and counts, per file:
 *   metric:<id>         a registry signature, or a computed write of a registered
 *                       output name (`runwayMonths: a / b`), outside that metric's
 *                       owner and mirrors. A plain read (`x: y.runwayMonths`) passes.
 *   constant:<id>       a copied registry constant (e.g. BASELINE_BURN_USD = 5_000).
 *   percentile-helper   a local percentile/quantile helper outside the shared one
 *                       (scripts/lib/stats.mjs).
 * Today's offenders live in scripts/company-guards/metric-owners-baseline.json
 * (file -> rule -> count, no line numbers). Jovie keeps company-guard baselines
 * under scripts/company-guards/ because the repo root allowlist keeps
 * .company-guards/ out of the tree; a consumer checkout's .company-guards/ copy
 * is read when the scripts/ one is absent. The guard fails only on a file/rule
 * not in the baseline or a count above it, and says when the baseline can
 * shrink. Paying offenders down is JOV-16611, not this guard.
 * @queue-drift-baseline {"baseline":"scripts/company-guards/metric-owners-baseline.json","semantic":"shrink-only","id":"metric-owners","check":"node scripts/metric-owners-guard.mjs (per file and rule counts can only fall, so two green PRs combine safely)"}
 * Exit codes: 0 ok, 1 new violations (or a refused baseline growth), 2 malformed
 * registry or baseline.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REGISTRY_PATH = 'canon/metrics.json';
export const REGISTRY_SCHEMA = 'jovie.company-metrics/v1';
export const BASELINE_PATH =
  'scripts/company-guards/metric-owners-baseline.json';
export const CONSUMER_BASELINE_PATH =
  '.company-guards/metric-owners-baseline.json';
export const BASELINE_SCHEMA = 'jovie.metric-owners-baseline/v1';
export const PERCENTILE_RULE = 'percentile-helper';
const EXTERNAL_REPOS = new Set(['ci', 'summer-config']);

const SCANNED = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|py)$/u;
const SKIPPED =
  /(?:^|\/)(?:node_modules|fixtures|__tests__|__snapshots__|tests?|e2e|bench|vendor|dist|\.next)\/|\.(?:test|spec|stories|gen|bench|perf|d)\.[^/]+$|(?:^|\/)test_[^/]*\.py$|^(?:docs|canon|\.agents|\.claude|apps\/web\/drizzle)\/|^scripts\/metric-owners-guard\.mjs$/u;

/** Local percentile helper definitions (JS/TS and Python). */
const PERCENTILE_HELPER = [
  /(?:\bfunction\s+|\b(?:const|let|var)\s+)[\w$]*(?:[pP]ercentile|[qQ]uantile)[\w$]*\s*(?:=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::[^=]*)?=>|[<(])/gu,
  /(?:\bfunction\s+|\b(?:const|let|var)\s+)_?pctl?\s*(?:=\s*)?\(\s*(?:values|sorted|samples|ordered|xs|list)\b/gu,
  /\bdef\s+\w*(?:percentile|quantile)\w*\s*\(/gu,
  /\bdef\s+_?pctl?\s*\(\s*(?:values|sorted|samples|ordered|xs|v)\b/gu,
];

export function scannable(path) {
  return SCANNED.test(path) && !SKIPPED.test(path);
}

class InputError extends Error {}

const ownerPath = owner =>
  typeof owner === 'string' ? owner.split('#')[0] : null;

function compile(pattern, where) {
  try {
    return new RegExp(pattern, 'gu');
  } catch (error) {
    throw new InputError(
      `${where}: invalid regex ${pattern}: ${error.message}`
    );
  }
}

/**
 * Validate canon/metrics.json and compile its rules. Throws InputError on a
 * malformed registry (exit 2). `exists` checks jovie owner paths.
 * @param {any} registry
 * @param {(path: string) => boolean} [exists]
 */
export function loadRules(registry, exists = _path => true) {
  const fail = message => {
    throw new InputError(`${REGISTRY_PATH}: ${message}`);
  };
  if (!registry || typeof registry !== 'object') fail('not an object');
  if (registry.schema !== REGISTRY_SCHEMA)
    fail(`schema must be ${REGISTRY_SCHEMA}`);
  if (!Array.isArray(registry.metrics) || registry.metrics.length === 0)
    fail('metrics must be a non-empty array');
  const percentileOwner = ownerPath(registry.percentile?.owner);
  if (!percentileOwner || !exists(percentileOwner))
    fail('percentile.owner must name an existing jovie module');
  // The TS faces of a metric family (business-kpis.ts, CANONICAL_METRICS) hold
  // definitions, not computations, so no metric rule reads them as an offender.
  const faces = Object.values(registry.families ?? {}).flatMap(family =>
    [family?.tsFace, family?.displayLayer].map(ownerPath).filter(Boolean)
  );
  for (const face of faces)
    if (!exists(face)) fail(`family face ${face} does not exist`);
  const ids = new Set();
  const metrics = registry.metrics.map(metric => {
    const at = `metric ${metric?.id ?? '<no id>'}`;
    if (!/^[a-z0-9_]+$/u.test(metric?.id ?? '')) fail(`${at}: bad id`);
    if (ids.has(metric.id)) fail(`${at}: duplicate id`);
    ids.add(metric.id);
    for (const field of ['title', 'definition', 'window', 'servedAt'])
      if (typeof metric[field] !== 'string' || !metric[field])
        fail(`${at}: ${field} required`);
    if (!Array.isArray(metric.readers) || metric.readers.length === 0)
      fail(`${at}: readers required`);
    const { owner } = metric;
    if (typeof owner === 'string') {
      if (!exists(ownerPath(owner)))
        fail(`${at}: owner ${owner} does not exist`);
    } else if (
      !owner ||
      !EXTERNAL_REPOS.has(owner.repo) ||
      typeof owner.ref !== 'string' ||
      !owner.ref
    ) {
      fail(
        `${at}: owner must be a jovie path or {repo: ci|summer-config, ref}`
      );
    }
    for (const mirror of metric.mirrors ?? [])
      if (!exists(mirror)) fail(`${at}: mirror ${mirror} does not exist`);
    if (!Array.isArray(metric.signatures)) fail(`${at}: signatures required`);
    if (!Array.isArray(metric.outputs)) fail(`${at}: outputs required`);
    for (const name of metric.outputs)
      if (!/^[A-Za-z_$][\w$]*$/u.test(name))
        fail(`${at}: output ${name} is not an identifier`);
    const exempt = new Set(
      [ownerPath(owner), ...(metric.mirrors ?? []), ...faces].filter(Boolean)
    );
    return {
      rule: `metric:${metric.id}`,
      id: metric.id,
      owner,
      servedAt: metric.servedAt,
      exempt,
      signatures: metric.signatures.map(s => compile(s, at)),
      writer: metric.outputs.length
        ? new RegExp(
            `(?<![\\w$])["']?(?:${metric.outputs.join('|')})["']?\\]?\\s*(?::|=(?![=>]))`,
            'gu'
          )
        : null,
    };
  });
  const constants = (registry.copiedConstants ?? []).map(constant => {
    const at = `copiedConstants ${constant?.id ?? '<no id>'}`;
    if (!/^[a-z0-9-]+$/u.test(constant?.id ?? '')) fail(`${at}: bad id`);
    const metric = metrics.find(m => m.id === constant.metric);
    if (!metric) fail(`${at}: metric ${constant.metric} is not registered`);
    return {
      rule: `constant:${constant.id}`,
      exempt: metric.exempt,
      pattern: compile(constant.pattern, at),
      hint: constant.note ?? '',
    };
  });
  return { metrics, constants, percentileOwner, registry };
}

const count = (re, text) => {
  re.lastIndex = 0;
  return (text.match(re) ?? []).length;
};

/** Right side of a `name: …` / `name = …` up to the end of its expression. */
function rhsAt(text, start) {
  let depth = 0;
  let quote = null;
  let out = '';
  for (let i = start; i < text.length && out.length < 400; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += ' S ';
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (c === ',' || c === ';' || c === '\n')) break;
    out += c;
  }
  return out.replace(/\/\/.*$|\s#.*$/u, '');
}

const COMPUTED =
  /[\w$)\]]\s*[-+*/%]\s*[\w$(.[]|\.length\b|\breduce\(|\bsum\(|\blen\(|\bMath\.\w+\(/u;

/** Computed writes of a metric output (a plain read or a type annotation passes). */
export function computedWrites(writer, text) {
  if (!writer) return 0;
  writer.lastIndex = 0;
  let n = 0;
  for (const match of text.matchAll(writer)) {
    if (COMPUTED.test(rhsAt(text, match.index + match[0].length))) n++;
  }
  return n;
}

// Counter entry points and storage owners from docs/analytics/METRIC_WRITERS.md.
// Match imports as well as calls so aliases cannot create another route.
const COUNTER_WRITES = [
  [
    'profile-view',
    'app/api/audience/visit/route.ts',
    /\b(?:writeDailyProfileViews|incrementProfileViews)\b/gu,
  ],
  [
    'arrival',
    'app/l/[code]/page.tsx',
    /\b(?:recordSmartLinkArrival|recordSmartLinkClick)\b/gu,
  ],
  [
    'daily',
    'lib/analytics/daily-profile-views.ts',
    /\.(?:insert|update)\(\s*dailyProfileViews\b|\b(?:insert\s+into|update)\s+"?daily_profile_views\b/giu,
  ],
  [
    'arrival-count',
    'lib/smart-link-mvp/store.ts',
    /smartLinks\.clickCount\s*\}?\s*\+|click_count\s*=\s*click_count\s*\+/gu,
  ],
  [
    'social',
    'app/api/track/route.ts',
    /socialLinks\.clicks\s*\}?\s*\+|clicks\s*=\s*clicks\s*\+/gu,
  ],
  [
    'visits',
    'app/api/audience/visit/route.ts',
    /\bvisits\s*\}?\s*\+|\.insert\(\s*audienceMembers\s*\)[^;]{0,800}\bvisits\s*:\s*1\b/gu,
  ],
  [
    'clicks',
    'app/api/track/route.ts',
    /\.insert\(\s*clickEvents\b|\binsert\s+into\s+"?click_events\b/giu,
  ],
  [
    'link-view',
    'app/l/[code]/page.tsx',
    /\btrackServerEvent\(\s*['"]smart_link_viewed['"]/gu,
  ],
  [
    'link-tap',
    'app/api/track/smart-link.ts',
    /\btrackServerEvent\(\s*['"]smart_link_destination_clicked['"]/gu,
  ],
];

const DISPLAY_FIELD =
  /(?:Count|Clicks|Views|Visits|Followers|Streams|Subscribers|CreditsUsed|Usage|Limit|Plan|_clicks|_views|_visits)$|^(?:count|total|visits|views|clicks|usage|used|remaining|subscribers|unique_users|identified_users|capture_rate|plan|planId|tier|isPro|isPaid|isTrial|isSubscribed|hasSubscription|canAccess\w+)$/u;
const DISPLAY_LIST =
  /^(?:tasks|visitors|members|releases|actions|plans|entitlements|subscribers|audience|inbox)$/u;
const FALLBACK =
  /\b([\w$]+)(?:\?*\.length)?\s*(?:\?\?|\|\|)\s*(0\b|false\b|\[\s*\]|['"](?:free)?['"])/gu;

function screenHits(path, source, add) {
  if (
    !/^apps\/web\/(?:components|app|lib|hooks)\//u.test(path) ||
    /\.test-fixtures\./u.test(path)
  )
    return;
  const file = path.slice('apps/web/'.length);
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gmu, ' ');
  for (const [name, owner, pattern] of COUNTER_WRITES) {
    if (file === owner) continue;
    if (
      name === 'profile-view' &&
      file === 'lib/analytics/daily-profile-views.ts'
    )
      continue;
    if (name === 'arrival' && file === 'lib/smart-link-mvp/store.ts') continue;
    add('counter:' + name, count(pattern, code));
  }
  if (
    !/\.[jt]sx$|^(?:components|hooks|lib\/(?:app-shell|inbox|queries))\/|^lib\/analytics\/(?:authorized-read|metric-definitions)\.ts$/u.test(
      file
    )
  )
    return;
  for (const match of code.matchAll(
    /\?\s*(?:[\w$]+\??\.)*([\w$]+)\s*:\s*(?:0\b|false\b|\[\s*\]|['"](?:free)?['"])/gu
  )) {
    if (DISPLAY_FIELD.test(match[1]) || DISPLAY_LIST.test(match[1]))
      add('display:' + match[1], 1);
  }
  for (const [expression, field, fallback] of code.matchAll(FALLBACK)) {
    if (
      (DISPLAY_FIELD.test(field) &&
        (!fallback.startsWith('[') || /plan|usage/iu.test(field))) ||
      /^(?:rows|items|links|messages|events)\?*\.length/u.test(expression) ||
      (DISPLAY_LIST.test(field) &&
        (fallback.startsWith('[') || expression.includes('.length')))
    ) {
      add('display:' + field, 1);
    }
  }
}

/** Per-rule hit counts in one file's text. */
export function scanText(path, text, rules) {
  const hits = {};
  const add = (rule, n) => {
    if (n > 0) hits[rule] = (hits[rule] ?? 0) + n;
  };
  screenHits(path, text, add);
  for (const metric of rules.metrics) {
    if (metric.exempt.has(path)) continue;
    for (const signature of metric.signatures)
      add(metric.rule, count(signature, text));
    add(metric.rule, computedWrites(metric.writer, text));
  }
  for (const constant of rules.constants)
    if (!constant.exempt.has(path))
      add(constant.rule, count(constant.pattern, text));
  if (path !== rules.percentileOwner)
    for (const helper of PERCENTILE_HELPER)
      add(PERCENTILE_RULE, count(helper, text));
  return hits;
}

/** { file: { rule: count } } over scannable files; `read` returns null to skip. */
export function scan(files, rules, read) {
  const counts = {};
  for (const file of [...files].sort()) {
    if (!scannable(file)) continue;
    const text = read(file);
    if (text == null) continue;
    const hits = scanText(file, text, rules);
    if (Object.keys(hits).length) counts[file] = hits;
  }
  return counts;
}

/** Offenders not in the baseline, or above their baselined count. */
export function violations(counts, baseline) {
  const out = [];
  for (const [file, rules] of Object.entries(counts))
    for (const [rule, found] of Object.entries(rules)) {
      const allowed = baseline[file]?.[rule] ?? 0;
      if (found > allowed) out.push({ file, rule, found, allowed });
    }
  return out;
}

/** Baseline entries whose count fell (or vanished): the baseline can shrink. */
export function slack(counts, baseline) {
  const out = [];
  for (const [file, rules] of Object.entries(baseline))
    for (const [rule, allowed] of Object.entries(rules)) {
      const found = counts[file]?.[rule] ?? 0;
      if (found < allowed) out.push({ file, rule, found, allowed });
    }
  return out;
}

const sortEntries = entries =>
  Object.fromEntries(
    Object.entries(entries)
      .filter(([, rules]) => Object.keys(rules).length)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([file, rules]) => [
        file,
        Object.fromEntries(
          Object.entries(rules).sort(([a], [b]) => a.localeCompare(b))
        ),
      ])
  );

/** Shrink-only next baseline: min(baseline, today), dropping what is gone. */
export function tighten(counts, baseline) {
  const next = {};
  for (const [file, rules] of Object.entries(baseline))
    for (const [rule, allowed] of Object.entries(rules)) {
      const found = counts[file]?.[rule] ?? 0;
      if (found > 0) (next[file] ??= {})[rule] = Math.min(allowed, found);
    }
  return sortEntries(next);
}

/** Validate a parsed baseline file and return its entries (InputError when malformed). */
export function parseBaseline(raw) {
  if (raw?.schema !== BASELINE_SCHEMA)
    throw new InputError(`baseline: schema must be ${BASELINE_SCHEMA}`);
  const entries = raw.entries;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries))
    throw new InputError('baseline: entries must be an object');
  for (const [file, rules] of Object.entries(entries)) {
    if (!rules || typeof rules !== 'object' || Array.isArray(rules))
      throw new InputError(`baseline: ${file} must map rule -> count`);
    for (const [rule, n] of Object.entries(rules))
      if (!Number.isInteger(n) || n < 1)
        throw new InputError(
          `baseline: ${file} ${rule} must be a positive integer`
        );
  }
  return entries;
}

export const serializeBaseline = entries =>
  `${JSON.stringify({ schema: BASELINE_SCHEMA, entries: sortEntries(entries) }, null, 2)}\n`;

function gitRoot() {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });
  return top.status === 0 ? top.stdout.trim() : process.cwd();
}

function readBaseBaseline(root, ref, baselineRel) {
  const revision = `${ref}:${baselineRel}`;
  const result = spawnSync('git', ['show', '--end-of-options', revision], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0)
    throw new InputError(`cannot read baseline at ${revision}`);
  try {
    return parseBaseline(JSON.parse(result.stdout));
  } catch (error) {
    throw new InputError(`${revision}: ${error.message}`);
  }
}

// The JSON budget is shrink-only. For new screen rules derive the same
// file/rule counts from the trusted base, never from the proposed checkout.
// Once a hit disappears on main there is no stale allowance to reuse.
function screenBaseline(root, ref, counts, baseline) {
  const result = { ...baseline };
  for (const [file, entries] of Object.entries(counts)) {
    if (!Object.keys(entries).some(rule => /^(counter|display):/u.test(rule)))
      continue;
    const blob = spawnSync(
      'git',
      ['show', '--end-of-options', ref + ':' + file],
      { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 }
    );
    // A new file (or unreadable base) gets zero allowances.
    if (blob.status !== 0) continue;
    const existing = {};
    screenHits(file, blob.stdout, (rule, n) => {
      if (n > 0) existing[rule] = (existing[rule] ?? 0) + n;
    });
    result[file] = { ...baseline[file], ...existing };
  }
  return result;
}

function trackedFiles(cwd) {
  const out = spawnSync('git', ['ls-files', '-z'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  return out.stdout.split('\0').filter(Boolean);
}

const readJson = (path, what) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new InputError(`${what}: ${error.message}`);
  }
};

const describeRule = (rule, rules) => {
  if (rule.startsWith('display:'))
    return (
      rule + ' preserve loading and unmeasured states (analytics/invariants.ts)'
    );
  if (rule.startsWith('counter:'))
    return rule + ' use the sole writer in docs/analytics/METRIC_WRITERS.md';
  if (rule === PERCENTILE_RULE)
    return `import percentile from ${rules.registry.percentile.owner.split('#')[0]} (${rules.registry.percentile.method})`;
  const metric = rules.metrics.find(m => rule === m.rule);
  if (metric) {
    const owner =
      typeof metric.owner === 'string'
        ? metric.owner
        : `${metric.owner.repo}:${metric.owner.ref}`;
    return `metric ${metric.id} is computed by ${owner}; read ${metric.servedAt}`;
  }
  return rules.constants.find(c => c.rule === rule)?.hint ?? rule;
};

/**
 * @param {string[]} argv
 * @param {{ root?: string, files?: string[], read?: (file: string) => string | null, baselinePath?: string, log?: Function, error?: Function, write?: Function }} [io]
 */
export function main(argv = process.argv.slice(2), io = {}) {
  const log = io.log ?? console.log;
  const error = io.error ?? console.error;
  const root = io.root ?? gitRoot();
  const exists = rel => existsSync(join(root, rel));
  const valueOf = flag =>
    argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined;
  const baseRef = valueOf('--base-ref');
  try {
    if (argv.includes('--base-ref') && !baseRef)
      throw new InputError('--base-ref requires a Git ref');
    if (!valueOf('--registry') && !exists(REGISTRY_PATH)) {
      if (baseRef) {
        const baseRegistry = spawnSync(
          'git',
          ['ls-tree', '--end-of-options', baseRef, '--', REGISTRY_PATH],
          { cwd: root, encoding: 'utf8' }
        );
        if (baseRegistry.status !== 0)
          throw new InputError(`cannot check registry at ${baseRef}`);
        if (baseRegistry.stdout.trim())
          throw new InputError(
            `${REGISTRY_PATH} is present at ${baseRef} but missing from this checkout`
          );
      }
      log('metric-owners-guard: not adopted on this checkout; skipped');
      return 0;
    }
    const rules = loadRules(
      readJson(
        join(root, valueOf('--registry') ?? REGISTRY_PATH),
        REGISTRY_PATH
      ),
      exists
    );
    const baselineRel =
      io.baselinePath ??
      valueOf('--baseline') ??
      (exists(BASELINE_PATH) || !exists(CONSUMER_BASELINE_PATH)
        ? BASELINE_PATH
        : CONSUMER_BASELINE_PATH);
    const baselineFile = join(root, baselineRel);
    const baseline = existsSync(baselineFile)
      ? parseBaseline(readJson(baselineFile, baselineRel))
      : {};
    if (baseRef) {
      const baseBaseline = readBaseBaseline(root, baseRef, baselineRel);
      const growth = violations(baseline, baseBaseline);
      if (growth.length) {
        error(`metric-owners-guard: ${baselineRel} may only shrink:`);
        for (const { file, rule, found, allowed } of growth)
          error(
            `  ${file} ${rule}: ${found} found, ${allowed} allowed by ${baseRef}`
          );
        return 1;
      }
    }
    const read =
      io.read ??
      (file => {
        try {
          return readFileSync(join(root, file), 'utf8');
        } catch {
          return null;
        }
      });
    const counts = scan(io.files ?? trackedFiles(root), rules, read);
    if (argv.includes('--list-screen-hits')) {
      for (const [file, hits] of Object.entries(counts)) {
        for (const [rule, n] of Object.entries(hits)) {
          if (/^(counter|display):/u.test(rule))
            log(file + ' ' + rule + ' ' + n);
        }
      }
    }
    const bad = violations(
      counts,
      screenBaseline(
        root,
        baseRef ?? process.env.SOURCE_GUARD_TRUSTED_REF ?? 'origin/main',
        counts,
        baseline
      )
    );

    if (argv.includes('--write-baseline')) {
      const write = io.write ?? ((path, text) => writeFileSync(path, text));
      if (bad.length) {
        error(
          `metric-owners-guard: refusing to grow ${baselineRel} (shrink-only) by ${bad.length} entr${bad.length === 1 ? 'y' : 'ies'}:`
        );
        for (const v of bad)
          error(
            `  ${v.file} ${v.rule}: ${v.found} found, ${v.allowed} allowed`
          );
        error('Fix the offenders before updating the baseline.');
        return 1;
      }
      const next = tighten(counts, baseline);
      write(baselineFile, serializeBaseline(next));
      const total = Object.values(next).reduce(
        (sum, r) => sum + Object.values(r).reduce((a, b) => a + b, 0),
        0
      );
      log(
        `metric-owners-guard: wrote ${baselineRel} (${Object.keys(next).length} files, ${total} hits)`
      );
      return 0;
    }

    if (bad.length) {
      error('metric-owners-guard: new metric ownership or display violations:');
      for (const v of bad)
        error(
          `  ${v.file} ${v.rule}: ${v.found} found, ${v.allowed} allowed. ${describeRule(v.rule, rules)}`
        );
      error(
        'Read the served value or import the owner. A new metric: register it in canon/metrics.json.'
      );
      return 1;
    }
    const loose = slack(counts, baseline);
    log(
      loose.length
        ? `metric-owners-guard: ok; the baseline can shrink by ${loose.length} entr${loose.length === 1 ? 'y' : 'ies'} (run node scripts/metric-owners-guard.mjs --write-baseline)`
        : 'metric-owners-guard: ok'
    );
    return 0;
  } catch (failure) {
    if (failure instanceof InputError) {
      error(`metric-owners-guard: ${failure.message}`);
      return 2;
    }
    throw failure;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv.slice(2);
  const baseRef =
    process.env.SOURCE_GUARD_TRUSTED_REF ||
    (process.env.GITHUB_BASE_REF && `origin/${process.env.GITHUB_BASE_REF}`);
  if (baseRef && !argv.includes('--base-ref')) argv.push('--base-ref', baseRef);
  process.exit(main(argv));
}
