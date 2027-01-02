import { APP_ROUTES } from '@/constants/routes';

const ID = /^[\w-]{1,128}$/;
const VIEW = /^(?:all|releases|merch|images|videos|audio|documents|archived)$/;
const STAGE = /^(?:all|idea|in_progress|out|documents)$/;
const DESKTOP_PAGES = new Map<string, Readonly<Record<string, RegExp>>>([
  [APP_ROUTES.DASHBOARD, {}],
  [APP_ROUTES.CHAT, { panel: /^profile$/ }],
  [APP_ROUTES.CHATS, {}],
  [APP_ROUTES.PRESENCE, {}],
  [
    APP_ROUTES.LIBRARY,
    {
      view: VIEW,
      preset: VIEW,
      stage: STAGE,
      section: STAGE,
      work: ID,
      document: ID,
    },
  ],
  [
    APP_ROUTES.CONTACTS,
    { tab: /^(?:contacts|audience|insights)$/, list: /^all$/ },
  ],
  [APP_ROUTES.CALENDAR, {}],
  [APP_ROUTES.RELEASES, {}],
  [APP_ROUTES.TASKS, {}],
]);

export function getDesktopOpenRoute(
  pathname: string,
  search: Pick<URLSearchParams, 'get'>
): string | null {
  const thread = `${APP_ROUTES.CHAT}/`;
  const page =
    pathname.startsWith(thread) && ID.test(pathname.slice(thread.length))
      ? APP_ROUTES.CHAT
      : pathname;
  const allowed = DESKTOP_PAGES.get(page);
  if (!allowed) return null;
  if (
    page === APP_ROUTES.LIBRARY &&
    (search.get('kit') !== null ||
      search.get('promotion') !== null ||
      search.get('view') === 'approved-photos')
  ) {
    return null;
  }

  const params = new URLSearchParams();
  for (const [key, pattern] of Object.entries(allowed)) {
    const value = search.get(key);
    if (value && pattern.test(value)) params.set(key, value);
  }
  return params.size ? `${pathname}?${params}` : pathname;
}
