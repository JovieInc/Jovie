/**
 * Inbox coverage (JOV-17585): the share of decision requests created anywhere
 * that appear as an Ovie inbox item within five minutes, over a fixed window.
 *
 * Pure and replayable: everything here reads one input snapshot
 * (`jovie.inbox-coverage-input/v1`) and never the clock or the network, so a
 * stored snapshot always yields the same report. scripts/inbox-coverage.mjs
 * collects the snapshot read-only and calls `computeInboxCoverage`.
 *
 * An inbox item is an `approval_queue_items` row (`jovie.approval/v1`). It
 * appeared when its `approval.item.opened` event was written: the item's own
 * `created_at` copies the source's timestamp, so it can't time appearance.
 */
import { NEEDS_TIM_DECISION_REQUEST_LABELS } from '../../apps/web/lib/ovie/needs-tim-labels.mjs';
import { summarize } from './stats.mjs';

export const INBOX_COVERAGE_SCHEMA = 'jovie.inbox-coverage/v1';
export const INBOX_COVERAGE_INPUT_SCHEMA = 'jovie.inbox-coverage-input/v1';
export const APPEARANCE_BUDGET_SECONDS = 300;
export const WINDOW_DAYS = 7;
/** Gate 1: slice-1 Ovie item types (Summer cards, Linear needs-Tim). */
export const SLICE1_COVERAGE_GATE = 0.9;

/**
 * Every source of decision requests. `inboxSource` is the
 * `jovie.approval/v1` source its items carry. A bridged source has no native
 * producer: only a matching origin marker on a Linear request can cover it.
 */
export const INBOX_REQUEST_SOURCES = {
  summer: {
    label: 'Summer cards filed for the founder',
    inboxSource: 'summer',
    slice: 1,
  },
  linear: {
    label: 'Linear issues labeled as needing Tim',
    inboxSource: 'linear',
    slice: 1,
  },
  ci: {
    label:
      'CI approval gates (reviewer-protected deployments, runs awaiting approval)',
    inboxSource: null,
    slice: null,
    via: 'linear',
  },
  capy: {
    label: 'Capy and agent thread asks (needs_you)',
    inboxSource: null,
    slice: null,
    via: 'linear',
  },
  claude: {
    label: 'Claude Duet questions for the founder',
    inboxSource: null,
    slice: null,
    via: 'linear',
  },
};

/**
 * Linear labels that mean "this issue waits on Tim's decision", from the same
 * module whose accept/decline subset the Inbox producer reads.
 */
export const LINEAR_NEEDS_TIM_LABELS = NEEDS_TIM_DECISION_REQUEST_LABELS;

const ISO =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function ms(value, what) {
  const at =
    typeof value === 'string' && ISO.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(at)) throw new Error(`${what}: not an ISO timestamp`);
  return at;
}

function optionalMs(value, what) {
  return value == null ? null : ms(value, what);
}

/** Window [end - days, end) as ISO strings, validated. */
export function coverageWindow(end, days = WINDOW_DAYS) {
  const endMs = ms(end, 'window end');
  if (!Number.isInteger(days) || days < 1)
    throw new Error('days must be a positive integer');
  return {
    start: new Date(endMs - days * 86_400_000).toISOString(),
    end: new Date(endMs).toISOString(),
  };
}

function sqlTimestamp(value) {
  return `'${new Date(ms(value, 'sql timestamp')).toISOString()}'::timestamptz`;
}

/**
 * One read statement that exports the window's Summer cards and every inbox
 * item opened from the window start to the observation time. Ids and
 * timestamps only: no titles, bodies or payloads leave the database.
 */
export function inboxCoverageExportSql({ start, end, observedAt }) {
  const s = sqlTimestamp(start);
  const e = sqlTimestamp(end);
  const o = sqlTimestamp(observedAt);
  return [
    'SELECT json_build_object(',
    "'summerCards', COALESCE((SELECT json_agg(json_build_object('id', value->>'id', 'createdAt', value->>'createdAt', 'decidedAt', value->>'decidedAt', 'status', value->>'status', 'resolution', value->>'resolution') ORDER BY value->>'createdAt', key)",
    "FROM ovie_operating_kv WHERE key LIKE 'summer-card:%'",
    `AND (value->>'createdAt')::timestamptz >= ${s} AND (value->>'createdAt')::timestamptz < ${e}), '[]'::json),`,
    "'inboxItems', COALESCE((SELECT json_agg(json_build_object('itemId', i.id, 'source', i.source, 'sourceRef', i.source_ref, 'dedupeKey', i.dedupe_key, 'workspace', i.workspace, 'state', i.state, 'decidedAt', i.decided_at, 'openedAt', ev.created_at) ORDER BY ev.created_at, i.id)",
    "FROM approval_queue_items i JOIN approval_queue_events ev ON ev.id = 'approval.item.opened:' || i.id::text",
    `WHERE ev.created_at >= ${s} AND ev.created_at <= ${o}), '[]'::json)`,
    ') AS export',
  ].join(' ');
}

const pgIso = value =>
  value == null
    ? null
    : new Date(
        ms(
          String(value)
            .replace(' ', 'T')
            .replace(/([+-]\d{2})$/, '$1:00'),
          'db timestamp'
        )
      ).toISOString();

/** The SQL export as snapshot parts: Summer requests and inbox items. */
export function fromDatabaseExport(exported) {
  const summerCards = Array.isArray(exported?.summerCards)
    ? exported.summerCards
    : [];
  const inboxItems = Array.isArray(exported?.inboxItems)
    ? exported.inboxItems
    : [];
  return {
    summer: {
      status: 'measured',
      requests: summerCards.map(card => ({
        sourceRef: String(card.id),
        createdAt: pgIso(card.createdAt),
        resolvedAt: pgIso(card.decidedAt),
        resolution: card.resolution ?? null,
      })),
    },
    inboxItems: inboxItems.map(item => ({
      itemId: String(item.itemId),
      source: String(item.source),
      sourceRef: String(item.sourceRef),
      dedupeKey: String(item.dedupeKey),
      state: String(item.state),
      openedAt: pgIso(item.openedAt),
      decidedAt: pgIso(item.decidedAt),
    })),
  };
}

/**
 * A Linear issue's needs-Tim request: the first history entry that added one
 * of the labels, else the issue's creation (labeled when filed). Null when the
 * issue has none of the labels.
 */
export function linearNeedsTimRequest(issue, labels = LINEAR_NEEDS_TIM_LABELS) {
  const wanted = new Set(labels);
  const current = (issue?.labels?.nodes ?? []).map(label => label.name);
  if (!current.some(name => wanted.has(name))) return null;
  const added = (issue.history?.nodes ?? [])
    .filter(entry =>
      (entry.addedLabels ?? []).some(label => wanted.has(label.name))
    )
    .map(entry => ms(entry.createdAt, `${issue.identifier} history`));
  const requestedMs = added.length
    ? Math.min(...added)
    : ms(issue.createdAt, issue.identifier);
  const resolved = issue.completedAt ?? issue.canceledAt ?? null;
  const origin = /<!-- ovie-ask:(ci|capy|claude):([^\s<>]+) -->$/u.exec(
    issue.description?.trim() ?? ''
  );
  return {
    sourceRef: issue.id,
    aliases: [issue.identifier],
    ...(origin ? { origin: { source: origin[1], ref: origin[2] } } : {}),
    createdAt: new Date(requestedMs).toISOString(),
    resolvedAt: resolved
      ? new Date(ms(resolved, issue.identifier)).toISOString()
      : null,
  };
}

const key = (source, ref) => `${source}\u0000${ref}`;

function overlaps(a, b) {
  return a.openMs < b.closeMs && b.openMs < a.closeMs;
}

function rate(numerator, denominator) {
  return denominator === 0
    ? null
    : Number((numerator / denominator).toFixed(4));
}

/**
 * The report for one snapshot. Coverage counts only measured sources; an
 * unmeasured source is listed with what is missing and never counted as
 * covered or as zero.
 */
export function computeInboxCoverage(input) {
  if (input?.schema !== INBOX_COVERAGE_INPUT_SCHEMA)
    throw new Error(`input schema must be ${INBOX_COVERAGE_INPUT_SCHEMA}`);
  const startMs = ms(input.window?.start, 'window start');
  const endMs = ms(input.window?.end, 'window end');
  const observedMs = ms(input.observedAt, 'observedAt');
  if (endMs <= startMs) throw new Error('window end must follow its start');
  const budgetMs = APPEARANCE_BUDGET_SECONDS * 1000;
  if (observedMs < endMs + budgetMs)
    throw new Error(
      'observedAt must be at least the appearance budget after the window end'
    );

  const items = (input.inboxItems ?? [])
    .map(item => {
      const openMs = ms(item.openedAt, `item ${item.itemId} openedAt`);
      const decidedMs = optionalMs(
        item.decidedAt,
        `item ${item.itemId} decidedAt`
      );
      return {
        ...item,
        openMs,
        decidedMs,
        closeMs: item.state === 'open' ? observedMs : (decidedMs ?? observedMs),
      };
    })
    .filter(item => item.openMs <= observedMs)
    .sort((a, b) => a.openMs - b.openMs || a.itemId.localeCompare(b.itemId));
  const byRef = new Map();
  for (const item of items) {
    const k = key(item.source, item.sourceRef);
    if (!byRef.has(k)) byRef.set(k, []);
    byRef.get(k).push(item);
  }

  const sources = {};
  const bridges = new Map();
  const mirrored = new Set();
  for (const request of input.sources?.linear?.requests ?? []) {
    const origin = request.origin;
    if (
      !origin ||
      input.sources.linear.status !== 'measured' ||
      INBOX_REQUEST_SOURCES[origin.source]?.via !== 'linear'
    )
      continue;
    const native = input.sources[origin.source];
    if (
      native?.status !== 'measured' ||
      !native.requests.some(r => r.sourceRef === origin.ref)
    )
      continue;
    const k = key(origin.source, origin.ref);
    if (!bridges.has(k)) bridges.set(k, []);
    bridges.get(k).push(request.sourceRef, ...(request.aliases ?? []));
    mirrored.add(request.sourceRef);
  }
  const unmeasured = [];
  const resolvedRequests = new Map();
  let measuredRequests = 0;
  let measuredCovered = 0;
  let slice1Requests = 0;
  let slice1Covered = 0;

  for (const [id, meta] of Object.entries(INBOX_REQUEST_SOURCES)) {
    const source = input.sources?.[id];
    if (!source || source.status !== 'measured') {
      const entry = {
        source: id,
        label: meta.label,
        reason: source?.reason ?? 'not collected',
        missing: source?.missing ?? null,
      };
      unmeasured.push(entry);
      sources[id] = { status: 'unmeasured', ...entry };
      continue;
    }
    const counts = {
      requests: 0,
      covered: 0,
      late: 0,
      missing: 0,
      resolvedBeforeAppearing: 0,
    };
    const appearance = [];
    const resolution = [];
    for (const request of source.requests ?? []) {
      if (id === 'linear' && mirrored.has(request.sourceRef)) continue;
      const createdMs = ms(request.createdAt, `${id} request createdAt`);
      if (createdMs < startMs || createdMs >= endMs) continue;
      const resolvedMs = optionalMs(
        request.resolvedAt,
        `${id} request resolvedAt`
      );
      counts.requests += 1;
      if (resolvedMs != null) resolution.push((resolvedMs - createdMs) / 1000);
      const refs = meta.via
        ? (bridges.get(key(id, request.sourceRef)) ?? [])
        : [request.sourceRef, ...(request.aliases ?? [])].filter(Boolean);
      const matched = refs
        .flatMap(ref => byRef.get(key(meta.via ?? meta.inboxSource, ref)) ?? [])
        .filter(item => item.openMs >= createdMs)
        .sort((a, b) => a.openMs - b.openMs);
      for (const item of matched)
        if (resolvedMs != null) resolvedRequests.set(item.itemId, resolvedMs);
      const first = matched[0];
      if (!first) {
        counts.missing += 1;
        if (resolvedMs != null) counts.resolvedBeforeAppearing += 1;
        continue;
      }
      const latencyMs = Math.max(0, first.openMs - createdMs);
      appearance.push(latencyMs / 1000);
      if (latencyMs <= budgetMs) counts.covered += 1;
      else counts.late += 1;
      if (resolvedMs != null && resolvedMs < first.openMs)
        counts.resolvedBeforeAppearing += 1;
    }
    sources[id] = {
      status: 'measured',
      label: meta.label,
      inboxSource: meta.inboxSource,
      ...(meta.via ? { via: meta.via } : {}),
      slice: meta.slice,
      ...counts,
      coverage: rate(counts.covered, counts.requests),
      appearanceSeconds: summarize(appearance),
      requestToResolvedSeconds: summarize(resolution),
      ...(source.note ? { note: source.note } : {}),
    };
    measuredRequests += counts.requests;
    measuredCovered += counts.covered;
    if (meta.slice === 1) {
      slice1Requests += counts.requests;
      slice1Covered += counts.covered;
    }
  }

  const windowItems = items.filter(
    item => item.openMs >= startMs && item.openMs < endMs
  );
  let duplicates = 0;
  for (const group of byRef.values())
    group.forEach((item, index) => {
      if (!windowItems.includes(item)) return;
      if (group.slice(0, index).some(earlier => overlaps(earlier, item)))
        duplicates += 1;
    });
  const lost = windowItems.filter(item => {
    const resolvedMs = resolvedRequests.get(item.itemId);
    return (
      item.state === 'open' &&
      resolvedMs != null &&
      resolvedMs + budgetMs <= observedMs
    );
  }).length;
  const decided = windowItems.filter(
    item => item.state === 'decided' && item.decidedMs != null
  );
  const slice1Coverage = rate(slice1Covered, slice1Requests);

  return {
    schema: INBOX_COVERAGE_SCHEMA,
    window: {
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
    },
    observedAt: new Date(observedMs).toISOString(),
    appearanceBudgetSeconds: APPEARANCE_BUDGET_SECONDS,
    coverage: {
      scope:
        'measured sources only; unmeasured sources are listed, never counted',
      measured: rate(measuredCovered, measuredRequests),
      measuredRequests,
      measuredCovered,
      slice1: slice1Coverage,
      slice1Requests,
      slice1Covered,
    },
    gate: {
      name: 'Gate 1',
      metric: 'coverage.slice1 and coverage.measured with all sources',
      min: SLICE1_COVERAGE_GATE,
      pass:
        unmeasured.length === 0 &&
        slice1Requests > 0 &&
        measuredRequests > 0 &&
        slice1Covered / slice1Requests >= SLICE1_COVERAGE_GATE &&
        measuredCovered / measuredRequests >= SLICE1_COVERAGE_GATE,
    },
    sources,
    unmeasured,
    guards: {
      itemsOpenedInWindow: windowItems.length,
      duplicateItems: duplicates,
      crossSourceDuplicates: null,
      crossSourceDuplicatesNote:
        'jovie.approval/v1 has no ask key shared across sources, so a same-ask pair from two sources cannot be detected yet',
      lostItems: lost,
      expiredItems: windowItems.filter(item => item.state === 'expired').length,
      itemCreatedToDecidedSeconds: summarize(
        decided.map(item => (item.decidedMs - item.openMs) / 1000)
      ),
    },
  };
}
