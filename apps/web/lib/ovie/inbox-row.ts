import type { OvieInboxCase } from './inbox';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "12m", "5h", "3d", "6w": one narrow column in the inbox list. */
export function formatCompactAge(createdAt: string, now: number): string {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return '';
  const age = Math.max(0, now - created);
  if (age < HOUR) return `${Math.max(1, Math.floor(age / MINUTE))}m`;
  if (age < DAY) return `${Math.floor(age / HOUR)}h`;
  if (age < 14 * DAY) return `${Math.floor(age / DAY)}d`;
  return `${Math.floor(age / (7 * DAY))}w`;
}

/** First words of the document as plain text: no images, links or markup. */
export function inboxRowPreview(item: Pick<OvieInboxCase, 'body'>): string {
  return item.body
    .slice(0, 2_000)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/^[ \t]*(?:#{1,6}|[-*+>]|\d+\.)[ \t]+/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** The Linear issue behind a case, so the header links it once. */
export function linearIssueHref(
  item: Pick<OvieInboxCase, 'source' | 'evidence'>
): string | null {
  if (item.source.system !== 'linear') return null;
  return (
    item.evidence.find(ref => ref.startsWith('https://linear.app/')) ?? null
  );
}
