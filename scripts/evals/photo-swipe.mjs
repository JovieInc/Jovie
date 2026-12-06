import { readFileSync } from 'node:fs';

const DAY_MS = 86_400_000;
const BATCH_SIZE = 15;

function dateTime(day) {
  const timestamp = Date.parse(day);
  if (
    typeof day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== day
  ) {
    throw new Error('Expected a calendar date in YYYY-MM-DD format');
  }
  return timestamp;
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function safeParameter(value) {
  return (
    finiteNumber(value) ||
    typeof value === 'boolean' ||
    (Array.isArray(value) && value.length <= 16 && value.every(finiteNumber))
  );
}

function safeEdit(edit) {
  if (
    !/^coreimage-auto\/v[\w.-]+$/.test(edit?.engine ?? '') ||
    !Array.isArray(edit.filters) ||
    edit.filters.length > 64
  ) {
    throw new Error('Invalid photo edit metadata');
  }
  return {
    engine: edit.engine,
    filters: edit.filters.map(filter => {
      if (
        typeof filter?.name !== 'string' ||
        !/^CI[A-Za-z0-9]{1,126}$/.test(filter.name) ||
        !filter.params ||
        typeof filter.params !== 'object' ||
        Array.isArray(filter.params)
      ) {
        throw new Error('Invalid Core Image filter metadata');
      }
      const params = Object.entries(filter.params).sort(([a], [b]) =>
        compare(a, b)
      );
      if (
        !params.every(
          ([name, value]) =>
            /^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(name) && safeParameter(value)
        )
      ) {
        throw new Error('Invalid Core Image filter parameter');
      }
      return { name: filter.name, params: Object.fromEntries(params) };
    }),
  };
}

function compare(a, b) {
  return a < b ? -1 : Number(a > b);
}

function normalizeVerdict(event) {
  const { clientAssetKey, verdict, viewedOriginal, cull } = event;
  const instant = Date.parse(event.decidedAt);
  if (
    typeof clientAssetKey !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(clientAssetKey) ||
    !['keep', 'pass', 'undo'].includes(verdict) ||
    typeof viewedOriginal !== 'boolean' ||
    typeof event.decidedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(event.decidedAt) ||
    !Number.isFinite(instant) ||
    !Number.isSafeInteger(cull?.rank) ||
    cull.rank < 1 ||
    !Number.isSafeInteger(cull.faceCount) ||
    cull.faceCount < 0 ||
    !(cull.aestheticsOverall === null || finiteNumber(cull.aestheticsOverall))
  ) {
    throw new Error('Invalid photo verdict metadata');
  }
  return {
    clientAssetKey: clientAssetKey.toLowerCase(),
    verdict,
    decidedAt: new Date(instant).toISOString(),
    viewedOriginal,
    rank: cull.rank,
    faceCount: cull.faceCount,
    aestheticsOverall: cull.aestheticsOverall,
    edit: safeEdit(event.edit),
  };
}

function batchVerdicts(events) {
  const unique = new Map();
  for (const event of events) {
    const row = normalizeVerdict(event);
    const key = row.clientAssetKey + row.decidedAt;
    if (
      unique.has(key) &&
      JSON.stringify(unique.get(key)) !== JSON.stringify(row)
    ) {
      throw new Error('Conflicting photo verdicts share a replay key');
    }
    unique.set(key, row);
  }
  return [...unique.values()].sort(
    (a, b) =>
      compare(a.decidedAt, b.decidedAt) ||
      compare(a.clientAssetKey, b.clientAssetKey)
  );
}

function summarize(rows) {
  const decided = rows.length;
  const kept = rows.filter(row => row.verdict === 'keep').length;
  const editRegrets = rows.filter(
    row => row.verdict === 'pass' && row.viewedOriginal
  ).length;
  return {
    decided,
    kept,
    keepRate: decided ? kept / decided : null,
    editRegrets,
    editRegretRate: decided ? editRegrets / decided : null,
  };
}

function group(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const label = key(row);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(row);
  }
  return Object.fromEntries(
    [...groups]
      .sort(([a], [b]) => compare(a, b))
      .map(([label, items]) => [label, summarize(items)])
  );
}

function aestheticsBucket({ aestheticsOverall: score }) {
  if (score === null) return 'unknown';
  if (score < 0) return 'below-0';
  return score < 0.5 ? '0-to-below-0.5' : '0.5-and-up';
}

function filterSet({ edit }) {
  return (
    [...new Set(edit.filters.map(filter => filter.name))].sort().join('+') ||
    'none'
  );
}

export function evaluatePhotoSwipes({ fromDay, throughDay, batches }) {
  const start = dateTime(fromDay);
  const end = dateTime(throughDay);
  if (start > end) throw new Error('Photo eval date range is reversed');

  const batchesByDay = new Map();
  for (const { day, verdicts } of batches) {
    const time = dateTime(day);
    if (time < start || time > end || batchesByDay.has(day)) {
      throw new Error(
        'Expected one batch per calendar day within the eval range'
      );
    }
    batchesByDay.set(day, batchVerdicts(verdicts));
  }

  const daily = {};
  const daysWithNoBatch = [];
  const cases = [];
  const top15 = [];
  let decidedPhotos = 0;
  for (let time = start; time <= end; time += DAY_MS) {
    const day = new Date(time).toISOString().slice(0, 10);
    const events = batchesByDay.get(day);
    if (!events) {
      daysWithNoBatch.push(day);
      continue;
    }

    const latest = new Map();
    for (const row of events) {
      latest.set(row.clientAssetKey, row);
      if (row.verdict === 'pass' && row.viewedOriginal) {
        const { clientAssetKey, decidedAt, verdict, edit } = row;
        cases.push({ clientAssetKey, decidedAt, verdict, edit });
      }
    }
    const decided = [...latest.values()].filter(row => row.verdict !== 'undo');
    decidedPhotos += decided.length;
    const top = decided.filter(row => row.rank <= BATCH_SIZE);
    top15.push(...top);
    daily[day] = summarize(top);
  }

  const firstBatchDay = Object.keys(daily)[0] ?? null;
  const elapsedDays =
    firstBatchDay === null ? null : (end - dateTime(firstBatchDay)) / DAY_MS;
  return {
    schema: 'jovie-photo-swipe-eval/v1',
    fromDay,
    throughDay,
    firstBatchDay,
    decidedPhotos,
    reevaluationDue:
      decidedPhotos >= 200 || (elapsedDays !== null && elapsedDays >= 14),
    top15: summarize(top15),
    daily,
    daysWithNoBatch,
    byRank: group(top15, row => row.rank),
    byAesthetics: group(top15, aestheticsBucket),
    byFaceCount: group(top15, row => row.faceCount),
    byFilterSet: group(top15, filterSet),
    byEditEngine: group(top15, row => row.edit.engine),
    cases,
  };
}

if (import.meta.main) {
  try {
    const input = readFileSync(0, 'utf8');
    const { cases, ...report } = evaluatePhotoSwipes(JSON.parse(input));
    if (process.argv[2] === '--cases' && process.argv.length === 3) {
      process.stdout.write(`${JSON.stringify(cases, null, 2)}\n`);
    } else if (process.argv.length === 2) {
      process.stdout.write(
        `${JSON.stringify({ ...report, caseCount: cases.length }, null, 2)}\n`
      );
    } else {
      throw new Error(
        'Usage: node scripts/evals/photo-swipe.mjs [--cases] < input.json'
      );
    }
  } catch {
    console.error(
      'Photo eval failed. Check the input contract and command arguments.'
    );
    process.exitCode = 1;
  }
}
