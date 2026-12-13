export type ContactsWorkspaceTab = 'contacts' | 'audience' | 'insights';

export function resolveContactsWorkspaceTab(
  value: string | readonly string[] | undefined
): ContactsWorkspaceTab {
  if (value === 'audience') return 'audience';
  if (value === 'insights') return 'insights';
  return 'contacts';
}
