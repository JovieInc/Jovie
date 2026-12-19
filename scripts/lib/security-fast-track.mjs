/**
 * Security fast-track lane (JOV-17523, Tim 2026-12-18: "these security updates,
 * especially the ones from OpenAI, get fast tracked ... They should always have
 * their own lane in CI and be able to jump to front of the queue" and "if it's
 * a high severity security patch, it shouldn't sit in the queue").
 *
 * Covered PRs: Dependabot, Codex Security ("[Codex Security] ..." on a
 * `codex-security/` branch), security-advisory fixes and `fix(security)`.
 * High and critical admit with `jump: true` through the single Green Enroll
 * site (compounding-queue-jump.mjs). Medium and low keep tail admission. No
 * tier skips or weakens a required check.
 *
 * Severity is a label. The Security PR Lane workflow writes it from Dependabot
 * alert severity; Codex Security findings default to high (OpenAI only opens a
 * patch for a validated finding and the body carries no severity). A person
 * may set or raise the label by hand.
 */

export const SECURITY_FAST_TRACK_LABEL = 'security-fast-track';
export const SECURITY_SEVERITY_PREFIX = 'security-severity:';
export const SEVERITIES = Object.freeze(['critical', 'high', 'medium', 'low']);
export const JUMP_SEVERITIES = Object.freeze(['critical', 'high']);
export const CODEX_SECURITY_HEAD_PREFIX = 'codex-security/';
export const CODEX_SECURITY_TITLE_RE = /^\[codex security\]/i;
export const FIX_SECURITY_TITLE_RE = /^fix\(security\)!?:/i;
export const ADVISORY_ID_RE = /\bGHSA(?:-[23456789cfghjmpqrvwx]{4}){3}\b/gi;
export const DEPENDABOT_AUTHORS = Object.freeze([
  'dependabot[bot]',
  'app/dependabot',
  'dependabot',
]);
/** Green-to-merge budget for high and critical security PRs (seconds). */
export const SECURITY_GREEN_TO_MERGE_BUDGET_S = 3600;

const RANK = { critical: 0, high: 1, medium: 2, low: 3 };

function labelList(pr) {
  const nodes = pr?.labels?.nodes ?? pr?.labels ?? [];
  return nodes.map(item =>
    String(typeof item === 'string' ? item : (item?.name ?? '')).toLowerCase()
  );
}

function headRef(pr) {
  return String(pr?.headRefName ?? pr?.head?.ref ?? '');
}

function authorLogin(pr) {
  return String(
    pr?.author?.login ?? pr?.user?.login ?? pr?.authorLogin ?? ''
  ).toLowerCase();
}

export function normalizeSeverity(value) {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  if (text === 'moderate') return 'medium';
  return SEVERITIES.includes(text) ? text : null;
}

/** Highest of the given severities, or null. */
export function maxSeverity(values) {
  let best = null;
  for (const value of values ?? []) {
    const severity = normalizeSeverity(value);
    if (severity && (best === null || RANK[severity] < RANK[best])) {
      best = severity;
    }
  }
  return best;
}

export function severityLabel(severity) {
  const normalized = normalizeSeverity(severity);
  if (!normalized) throw new Error(`unknown security severity: ${severity}`);
  return `${SECURITY_SEVERITY_PREFIX}${normalized}`;
}

export function isCodexSecurityPr(pr) {
  return (
    headRef(pr).startsWith(CODEX_SECURITY_HEAD_PREFIX) ||
    CODEX_SECURITY_TITLE_RE.test(String(pr?.title ?? ''))
  );
}

export function isDependabotPr(pr) {
  return (
    DEPENDABOT_AUTHORS.includes(authorLogin(pr)) ||
    headRef(pr).startsWith('dependabot/')
  );
}

export function advisoryIds(text) {
  return [
    ...new Set(
      [...String(text ?? '').matchAll(ADVISORY_ID_RE)].map(match =>
        match[0].toUpperCase()
      )
    ),
  ];
}

/** Which security source puts this PR in the lane, or null. */
export function securitySource(pr) {
  if (isCodexSecurityPr(pr)) return 'codex-security';
  if (isDependabotPr(pr)) return 'dependabot';
  if (FIX_SECURITY_TITLE_RE.test(String(pr?.title ?? '')))
    return 'fix-security';
  if (advisoryIds(`${pr?.title ?? ''}\n${pr?.body ?? ''}`).length > 0) {
    return 'security-advisory';
  }
  return null;
}

/**
 * Severity a PR carries right now: the highest severity label, else high for a
 * Codex Security branch, else null.
 */
export function securitySeverity(pr) {
  const fromLabels = maxSeverity(
    labelList(pr)
      .filter(name => name.startsWith(SECURITY_SEVERITY_PREFIX))
      .map(name => name.slice(SECURITY_SEVERITY_PREFIX.length))
  );
  if (fromLabels) return fromLabels;
  if (headRef(pr).startsWith(CODEX_SECURITY_HEAD_PREFIX)) return 'high';
  return null;
}

export function isSecurityFastTrackPr(pr) {
  return (
    labelList(pr).includes(SECURITY_FAST_TRACK_LABEL) ||
    headRef(pr).startsWith(CODEX_SECURITY_HEAD_PREFIX)
  );
}

/** High or critical: front-of-queue admission. */
export function isSecurityJumpPr(pr) {
  return (
    isSecurityFastTrackPr(pr) &&
    JUMP_SEVERITIES.includes(securitySeverity(pr) ?? '')
  );
}

/** Lower sorts earlier; Infinity when the PR is not a jump-tier security PR. */
export function securityJumpRank(pr) {
  if (!isSecurityJumpPr(pr)) return Number.POSITIVE_INFINITY;
  return RANK[securitySeverity(pr)];
}

/**
 * Packages a Dependabot PR bumps and the version each lands on, from its title
 * and body ("bump vite from 8.3.7 to 8.3.8", "Bumps [glob](...) from 1 to 2",
 * "Updates `basic-ftp` from 5.0.5 to 5.1.0"). The version is null when the
 * text names no target.
 * @returns {Map<string, string | null>}
 */
export function dependabotBumps(pr) {
  const text = `${pr?.title ?? ''}\n${pr?.body ?? ''}`;
  const bumps = new Map();
  for (const re of [
    /\bbump (@?[\w./-]+) from \S+ to v?([\w.+-]+)/gi,
    /\bBumps \[(@?[\w./-]+)\]\([^)]*\) from \S+ to v?([\w.+-]+)/g,
    /\bUpdates `(@?[\w./-]+)` from \S+ to v?([\w.+-]+)/g,
    /\bbump (@?[\w./-]+) from\b()/gi,
    /\bBumps \[(@?[\w./-]+)\]()/g,
  ]) {
    for (const match of text.matchAll(re)) {
      const name = match[1].toLowerCase();
      const version = match[2] ? match[2].replace(/\.$/, '') : null;
      if (!bumps.has(name) || (version && !bumps.get(name)))
        bumps.set(name, version);
    }
  }
  return bumps;
}

function versionParts(version) {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(version ?? ''));
  return match ? match.slice(1).map(part => Number(part ?? 0)) : null;
}

/** True unless both versions parse and `version` is below `floor`. */
export function reachesVersion(version, floor) {
  const have = versionParts(version);
  const want = versionParts(floor);
  if (!have || !want) return true;
  for (let index = 0; index < 3; index += 1) {
    if (have[index] !== want[index]) return have[index] > want[index];
  }
  return true;
}

/**
 * Open Dependabot alerts this PR fixes: its advisory id is cited in the PR, or
 * the PR bumps its package to at least the first patched version.
 * @param {object} pr
 * @param {Array<{
 *   state?: string;
 *   security_advisory?: { ghsa_id?: string; severity?: string };
 *   security_vulnerability?: {
 *     severity?: string;
 *     package?: { name?: string };
 *     first_patched_version?: { identifier?: string } | null;
 *   };
 *   dependency?: { package?: { name?: string } };
 * }>} alerts
 */
export function matchingAlerts(pr, alerts) {
  const cited = new Set(advisoryIds(`${pr?.title ?? ''}\n${pr?.body ?? ''}`));
  const bumps = dependabotBumps(pr);
  return (alerts ?? []).filter(alert => {
    if (alert?.state && alert.state !== 'open') return false;
    const ghsa = String(alert?.security_advisory?.ghsa_id ?? '').toUpperCase();
    if (ghsa && cited.has(ghsa)) return true;
    const name = String(
      alert?.security_vulnerability?.package?.name ??
        alert?.dependency?.package?.name ??
        ''
    ).toLowerCase();
    if (!name || !bumps.has(name)) return false;
    const patched =
      alert?.security_vulnerability?.first_patched_version?.identifier;
    return reachesVersion(bumps.get(name), patched);
  });
}

function alertSeverity(alert) {
  return (
    alert?.security_advisory?.severity ??
    alert?.security_vulnerability?.severity ??
    null
  );
}

/**
 * Classify one PR into the lane.
 * @returns {{ inLane: boolean; source: string | null; severity: string | null; basis: string }}
 */
export function classifySecurityPr(pr, { alerts = [] } = {}) {
  const source = securitySource(pr);
  if (!source)
    return {
      inLane: false,
      source: null,
      severity: null,
      basis: 'not-security',
    };
  const existing = securitySeverity(pr);
  const matched = matchingAlerts(pr, alerts);
  const fromAlerts = maxSeverity(matched.map(alertSeverity));
  if (fromAlerts) {
    return {
      inLane: true,
      source,
      severity: maxSeverity([fromAlerts, existing]),
      basis: `alerts:${matched
        .map(alert => alert.security_advisory?.ghsa_id)
        .filter(Boolean)
        .join(',')}`,
    };
  }
  if (existing)
    return { inLane: true, source, severity: existing, basis: 'label' };
  if (source === 'codex-security') {
    return {
      inLane: true,
      source,
      severity: 'high',
      basis: 'codex-security-default',
    };
  }
  if (source === 'dependabot') {
    return {
      inLane: true,
      source,
      severity: 'low',
      basis: 'dependabot-no-open-alert',
    };
  }
  return { inLane: true, source, severity: 'medium', basis: 'default' };
}

/**
 * Label writes that bring a PR to its classification. Severity only ratchets
 * up: a lower computed severity never removes a higher label a person set.
 */
export function planLabelChanges(pr, classification) {
  const labels = labelList(pr);
  const add = [];
  const remove = [];
  if (!classification.inLane) return { add, remove };
  if (!labels.includes(SECURITY_FAST_TRACK_LABEL))
    add.push(SECURITY_FAST_TRACK_LABEL);
  const want = severityLabel(classification.severity);
  if (!labels.includes(want)) add.push(want);
  for (const name of labels) {
    if (name.startsWith(SECURITY_SEVERITY_PREFIX) && name !== want)
      remove.push(name);
  }
  return { add, remove };
}

function time(value) {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? ms : null;
}

const ADMISSIBLE_MERGE_STATES = new Set(['CLEAN', 'HAS_HOOKS', 'UNSTABLE']);

function passed(context) {
  if (context.__typename === 'StatusContext' || context.state) {
    return String(context.state ?? '').toUpperCase() === 'SUCCESS';
  }
  return (
    String(context.status ?? '').toUpperCase() === 'COMPLETED' &&
    ['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(
      String(context.conclusion ?? '').toUpperCase()
    )
  );
}

function finishedAt(context) {
  return time(context.completedAt ?? context.createdAt);
}

/**
 * When the head went green, or null while it is not. A ready PR is green when
 * GitHub reports its required checks satisfied (CLEAN, HAS_HOOKS, UNSTABLE) or
 * it is in the merge queue; a draft has no merge state, so every context must
 * have passed. The time is the latest passing completion, which never
 * overstates the wait.
 * @param {{ isDraft?: boolean; isInMergeQueue?: boolean; mergeStateStatus?: string; contexts?: Array<object> }} pr
 */
export function greenSinceMs(pr) {
  const contexts = pr?.contexts ?? [];
  if (!contexts.length) return null;
  const ready = !pr.isDraft;
  const requiredGreen = ready
    ? Boolean(pr.isInMergeQueue) ||
      ADMISSIBLE_MERGE_STATES.has(
        String(pr.mergeStateStatus ?? '').toUpperCase()
      )
    : contexts.every(passed);
  if (!requiredGreen) return null;
  let latest = null;
  for (const context of contexts) {
    if (!passed(context)) continue;
    const at = finishedAt(context);
    if (at !== null) latest = latest === null ? at : Math.max(latest, at);
  }
  return latest;
}

/**
 * High and critical security PRs that have sat green past the budget.
 * @param {Array<{
 *   number: number;
 *   isDraft?: boolean;
 *   headRefName?: string;
 *   labels?: { nodes?: Array<{ name: string }> };
 *   mergeStateStatus?: string;
 *   isInMergeQueue?: boolean;
 *   contexts?: Array<object>;
 * }>} prs
 * @param {{ nowMs?: number; holdLabels?: string[]; budgetS?: number }} [options]
 */
export function securityFastTrackBreaches(
  prs,
  {
    nowMs = Date.now(),
    holdLabels = [],
    budgetS = SECURITY_GREEN_TO_MERGE_BUDGET_S,
  } = {}
) {
  const holds = new Set(holdLabels.map(name => name.toLowerCase()));
  const rows = [];
  for (const pr of prs ?? []) {
    if (!isSecurityJumpPr(pr)) continue;
    const held = labelList(pr).filter(name => holds.has(name));
    if (held.length) {
      rows.push({
        number: pr.number,
        severity: securitySeverity(pr),
        status: 'held',
        held,
      });
      continue;
    }
    const conflicted =
      String(pr.mergeStateStatus ?? '').toUpperCase() === 'DIRTY';
    const greenAt = conflicted ? null : greenSinceMs(pr);
    if (greenAt === null) {
      rows.push({
        number: pr.number,
        severity: securitySeverity(pr),
        status: conflicted ? 'conflicted' : 'not-green',
      });
      continue;
    }
    const waitedS = Math.max(0, Math.round((nowMs - greenAt) / 1000));
    rows.push({
      number: pr.number,
      severity: securitySeverity(pr),
      status: waitedS > budgetS ? 'breach' : 'within-budget',
      waitedS,
      draft: Boolean(pr.isDraft),
      queued: Boolean(pr.isInMergeQueue),
    });
  }
  return { rows, breaches: rows.filter(row => row.status === 'breach') };
}
