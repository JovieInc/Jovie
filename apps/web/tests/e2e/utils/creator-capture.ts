// Only inert view selectors survive into the public manifest. Never retain
// arbitrary link queries (including auth callbacks, tokens or return URLs).
const VIEW_KEYS = new Set([
  'view',
  'tab',
  'panel',
  'list',
  'section',
  'filter',
  'work',
]);
const PRIVATE =
  /\/(?:ov|admin|operator|hud|ops|book-preview|auth|checkout|logout|sign-out|delete-account)(?:\/|$)/i;

export function creatorPath(href: string, base: string): string | null {
  if (!URL.canParse(href, base)) return null;
  const url = new URL(href, base);
  if (
    url.origin !== new URL(base).origin ||
    url.username ||
    url.password ||
    !/^\/app(?:\/[\w-]+)*\/?$/.test(url.pathname) ||
    PRIVATE.test(url.pathname)
  )
    return null;
  const query = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (!VIEW_KEYS.has(key)) continue;
    if (!/^[\w-]+$/.test(value) || PRIVATE.test('/' + value)) return null;
    query.set(key, value);
  }
  query.sort();
  return url.pathname + (query.size ? '?' + query.toString() : '');
}

// Called in the browser. Admit only disclosure controls, never generic
// buttons, links, submit controls, menu commands or confirmation actions.
export function disclosure(element: Element) {
  const label = [
    element.getAttribute('aria-label'),
    element.getAttribute('title'),
    element.textContent,
    element.getAttribute('data-testid'),
    element.id,
    element.getAttribute('aria-controls'),
    element
      .getAttribute('aria-labelledby')
      ?.split(' ')
      .map(id => document.getElementById(id)?.textContent)
      .join(' '),
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (
    !label ||
    element.closest(
      'a,form,[role="alertdialog"],[aria-disabled="true"],[disabled]'
    ) ||
    element.matches(
      '[type="submit"],[type="reset"],[aria-selected="true"],[aria-expanded="true"]'
    ) ||
    /send|resend|pay|checkout|purchase|buy|charge|transfer|withdraw|subscribe|upgrade|trial|delete|remove|destroy|discard|publish|post now|schedule|share|invite|confirm|submit|save|connect|sign.out|log.out|admin|operator/i.test(
      label
    )
  )
    return null;
  const name = (
    element.getAttribute('aria-label') ||
    element.getAttribute('title') ||
    element.textContent ||
    element.getAttribute('data-testid') ||
    element.id
  )
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 90);
  if (element.matches('[role="tab"]')) return 'tab ' + name;
  if (
    element.matches(
      '[data-shell-release-row],[data-testid^="task-list-row-meta-"] button[title]'
    )
  )
    return 'panel release details';
  if (element.matches('[data-testid="artist-profile-rail-toggle"]'))
    return 'panel artist profile';
  if (!element.matches('button,[role="button"]')) return null;
  if (
    element.matches(
      '[aria-haspopup="menu"],[aria-haspopup="true"],[aria-haspopup="listbox"]'
    )
  )
    return 'menu ' + name;
  if (
    element.matches('[aria-haspopup="dialog"]') ||
    /^(?:open|show|view|edit) .*(?:dialog|details|profile|settings|preferences|filters?)$/i.test(
      name
    )
  )
    return 'dialog ' + name;
  if (element.matches('[aria-expanded="false"][aria-controls]'))
    return 'panel ' + name;
  return null;
}
