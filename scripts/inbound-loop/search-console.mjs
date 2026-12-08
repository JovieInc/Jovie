import { loadRegistry } from './inbound-loop.mjs';

export const SEARCH_CONSOLE_SOURCE = 'search-console-observation';
const PROPERTY = 'sc-domain:jov.ie';
const ORIGIN = 'https://jov.ie';

function isDate(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

// Decode a Search Analytics response requested with dimensions: ['page'].
// The request envelope carries the property and inclusive reporting dates.
export function decodeSearchConsolePages({
  property,
  startDate,
  endDate,
  response,
}) {
  if (property !== PROPERTY)
    throw new Error('Unexpected Search Console property');
  if (!isDate(startDate) || !isDate(endDate) || startDate > endDate) {
    throw new Error('Invalid Search Console date range');
  }
  if (response?.responseAggregationType !== 'byPage') {
    throw new Error('Invalid Search Console response');
  }
  const { rows = [] } = response;
  if (response.error || !Array.isArray(rows)) {
    throw new Error('Invalid Search Console response');
  }
  const seen = new Set();
  return rows.map(row => {
    const { keys, clicks, impressions } = row ?? {};
    const url = typeof keys?.[0] === 'string' ? URL.parse(keys[0]) : null;
    if (
      !Array.isArray(keys) ||
      keys.length !== 1 ||
      url?.origin !== ORIGIN ||
      keys[0] !== `${ORIGIN}${url.pathname}` ||
      seen.has(url.href)
    ) {
      throw new Error(
        'Expected a unique canonical jov.ie page in each Search Console row'
      );
    }
    if (
      !Number.isSafeInteger(clicks) ||
      !Number.isSafeInteger(impressions) ||
      clicks < 0 ||
      impressions < clicks
    ) {
      throw new Error('Invalid Search Console counts');
    }
    seen.add(url.href);
    return {
      sourceType: SEARCH_CONSOLE_SOURCE,
      property,
      url: url.href,
      startDate,
      endDate,
      clicks,
      impressions,
    };
  });
}

export function readSearchConsolePages(snapshot, registry = loadRegistry()) {
  const { active, allowed } = registry.adapters.demand;
  if (!active.includes(SEARCH_CONSOLE_SOURCE)) return [];
  if (!allowed.includes(SEARCH_CONSOLE_SOURCE)) {
    throw new Error('Search Console observations are not authorized');
  }
  return decodeSearchConsolePages(snapshot);
}
