export type ContactsWorkspaceTab = 'contacts' | 'audience' | 'insights';

export function resolveContactsWorkspaceTab(
  value: string | readonly string[] | undefined
): ContactsWorkspaceTab {
  if (value === 'audience') return 'audience';
  if (value === 'insights') return 'insights';
  return 'contacts';
}

/** Audience table params: any of these means the caller wants the full list. */
const AUDIENCE_FULL_LIST_PARAMS = [
  'view',
  'segments',
  'sort',
  'direction',
  'page',
  'pageSize',
  'panel',
] as const;

/** Legacy table links default to all people. A bare Audience URL starts on Identified. */
export function shouldShowAudienceFullList(
  searchParams: Readonly<Record<string, string | string[] | undefined>>
): boolean {
  if (searchParams.list === 'all') return true;
  return AUDIENCE_FULL_LIST_PARAMS.some(key => searchParams[key] !== undefined);
}
