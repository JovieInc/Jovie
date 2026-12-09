import type { OvieInbox } from './inbox';

/** One count and freshness vocabulary for operator Home, navigation and Inbox. */
export function operatorInboxCount(
  inbox: OvieInbox | undefined,
  refreshFailed = false
) {
  if (!inbox) return null;
  const count = inbox.cases.length;
  const openCases = `${count} open ${count === 1 ? 'case' : 'cases'}`;
  if (refreshFailed) {
    return { badge: `${count}`, label: `${openCases} at last refresh` };
  }
  if (inbox.issues.length) {
    return {
      badge: count ? `${count}+` : '—',
      label: count ? `At least ${openCases}` : 'Inbox count incomplete',
    };
  }
  return { badge: `${count}`, label: openCases };
}

/** Preserve a chosen case by identity, not position, if the queue reorders. */
export function activeInboxPreview(
  cases: readonly { readonly id: string }[],
  selectedId: string | null
): number {
  return Math.max(
    0,
    cases.findIndex(item => item.id === selectedId)
  );
}
