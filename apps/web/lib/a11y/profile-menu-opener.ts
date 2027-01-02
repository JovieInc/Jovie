const PROFILE_MENU_OPENER_SELECTOR =
  'button[aria-haspopup="dialog"][aria-label="Menu"]';

function isFocusableOpener(
  element: HTMLElement | null
): element is HTMLElement {
  return (
    element?.isConnected === true &&
    element !== document.body &&
    element !== document.documentElement &&
    !element.hasAttribute('inert') &&
    typeof element.focus === 'function'
  );
}

/** Stale opener nodes after a breakpoint presentation swap (header vs tab bar Menu). */
export function resolveProfileMenuOpener(
  stored: HTMLElement | null
): HTMLElement | null {
  if (isFocusableOpener(stored)) return stored;
  const candidate = document.querySelector<HTMLElement>(
    PROFILE_MENU_OPENER_SELECTOR
  );
  return isFocusableOpener(candidate) ? candidate : null;
}

export function isProfileMenuOpener(element: HTMLElement | null): boolean {
  return (
    element?.getAttribute('aria-label') === 'Menu' &&
    element.getAttribute('aria-haspopup') === 'dialog'
  );
}
