import { cronMinutesOfDay } from './cron-minutes.mjs';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

// Only a complete CDN request window proves absence. Runtime log levels
// miss successful calls and partial failures such as HTTP 207.
function requests(lines, start, end) {
  const rows = lines
    .trim()
    .split('\n')
    .map(line => JSON.parse(line));
  const footer = rows.pop();
  const summary = footer?.data ?? footer;
  if (
    footer?.type !== 'summary' ||
    summary.pagination?.hasMore !== false ||
    summary.excludedIntervals?.length !== 0 ||
    summary.recordsReturned !== rows.length
  )
    throw new Error('Incomplete cron request window');
  return rows
    .map(({ type, data }) => {
      const time =
        typeof data?.timestamp === 'number'
          ? data.timestamp
          : Date.parse(data?.timestamp);
      if (
        type !== 'request' ||
        !Number.isFinite(time) ||
        time < start ||
        time > end ||
        typeof data.requestHostname !== 'string' ||
        typeof data.requestMethod !== 'string' ||
        !Number.isInteger(data.httpStatus) ||
        data.httpStatus < 100 ||
        data.httpStatus > 599 ||
        typeof data.requestPath !== 'string'
      )
        throw new Error('Unreadable cron request');
      return { ...data, time };
    })
    .sort((a, b) => a.time - b.time);
}

function record(state, slot, status) {
  state.slot = slot;
  if (status === 200) {
    if (state.alert) state.pending = [...(state.pending ?? []), 'recovered'];
    delete state.alert;
    state.failed = false;
  } else {
    if (!state.alert && (state.failed || status === 'missed')) {
      state.alert = status;
      state.pending = [...(state.pending ?? []), status];
    }
    state.failed = true;
  }
}

// Spend Guard runs hourly. Overlap reads to absorb clock jitter and count
// each UTC slot once, even if Vercel retries an invocation.
export function observeCrons(crons, previous, lines, start, end) {
  const rows = requests(lines, start, end);
  const next = {};
  for (const { path, schedule } of crons) {
    if (!/^\/api\/cron\/[a-z0-9-]+$/.test(path) || !schedule.endsWith(' * * *'))
      throw new Error('Unsupported cron schedule');
    const times = cronMinutesOfDay(schedule);
    const state = { ...previous[path] };
    for (let day = start - (start % DAY); day <= end; day += DAY) {
      for (const time of times) {
        const slot = day + time * MINUTE;
        const deadline = slot + 15 * MINUTE;
        if (slot < start || deadline > end || slot <= state.slot) continue;
        const row = rows.findLast(
          r =>
            r.requestMethod === 'GET' &&
            r.requestHostname?.endsWith('.vercel.app') &&
            r.requestPath === path &&
            r.time >= slot &&
            r.time < deadline
        );
        record(state, slot, row?.httpStatus ?? 'missed');
      }
    }
    if (state.slot !== undefined) next[path] = state;
  }
  return next;
}
