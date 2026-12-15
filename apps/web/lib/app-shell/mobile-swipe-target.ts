// @coverage-via apps/web/components/organisms/AuthShell.test.tsx

function allowsShellSwipe(target: Element, boundary: Element) {
  for (
    let element: Element | null = target;
    element;
    element = element.parentElement
  ) {
    if (
      element.matches(
        'input, textarea, select, [contenteditable], [role="slider"], [data-shell-swipe-exclude]'
      )
    )
      return false;
    if (
      element.scrollWidth > element.clientWidth &&
      /^(auto|scroll)$/.test(globalThis.getComputedStyle(element).overflowX)
    ) {
      return false;
    }
    if (element === boundary) return true;
  }
  return false;
}

export function allowsMobileShellSwipe(
  target: EventTarget,
  shell: HTMLElement,
  pane: 'main' | 'sidebar' | 'rail'
) {
  if (!(target instanceof Element)) return false;

  // Both side panes use portals. A swipe can dismiss the active shell pane
  // from inside its dialog. Route-owned dialogs retain their gestures.
  const dialog = target.closest('[role="dialog"], [role="alertdialog"]');
  if (pane === 'main') return !dialog && allowsShellSwipe(target, shell);

  const paneSelector =
    pane === 'sidebar'
      ? '#shell-left-rail'
      : '#shell-artist-profile-rail, #shell-mobile-context-rail';
  return Boolean(
    dialog?.matches(paneSelector) && allowsShellSwipe(target, dialog)
  );
}
