import { spawnSync } from 'node:child_process';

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

export function screenHits(path, source, add) {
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
    add('counter:' + name, (code.match(pattern) ?? []).length);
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

// The JSON budget is shrink-only. For new screen rules derive the same
// file/rule counts from the trusted base, never from the proposed checkout.
// Once a hit disappears on main there is no stale allowance to reuse.
export function screenBaseline(root, ref, counts, baseline, log) {
  const result = { ...baseline };
  for (const [file, entries] of Object.entries(counts)) {
    if (!Object.keys(entries).some(rule => /^(counter|display):/u.test(rule)))
      continue;
    if (log)
      for (const [rule, n] of Object.entries(entries)) {
        if (/^(counter|display):/u.test(rule)) log(file + ' ' + rule + ' ' + n);
      }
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
