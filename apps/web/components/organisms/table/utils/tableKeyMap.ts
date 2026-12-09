/**
 * Shared key → action mapping for all table keyboard navigation.
 *
 * Single source of truth so that every table (UnifiedTable rows,
 * admin container-level nav, global listeners) responds to the
 * exact same keystrokes.
 */

import { isFormElement } from '@/lib/utils/keyboard';

export { isFormElement } from '@/lib/utils/keyboard';

const CONTROL_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'listbox',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'scrollbar',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'tree',
  'treeitem',
]);

export function isTableRowEventTarget(
  target: EventTarget | null,
  row: Element
): boolean {
  if (!(target instanceof Element) || !row.contains(target)) return false;
  for (
    let element: Element | null = target;
    element;
    element = element.parentElement
  ) {
    if (element === row) return true;
    if (
      element.matches(
        'tr, [role~="row"], a[href], area[href], button, input, label, select, textarea, summary, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"])'
      ) ||
      element
        .getAttribute('role')
        ?.split(/\s+/)
        .some(role => CONTROL_ROLES.has(role))
    ) {
      return false;
    }
  }
  return false;
}

function hasNestedRowControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const row = target.closest('tr, [role~="row"]');
  return row !== null && !isTableRowEventTarget(target, row);
}

export type TableNavAction =
  | 'next'
  | 'prev'
  | 'first'
  | 'last'
  | 'activate'
  | 'toggle'
  | 'select'
  | 'close'
  | null;

/**
 * Maps a keyboard event key to a table navigation action.
 * Returns null if the key should be ignored.
 *
 * All navigation keys return null when target is a form element
 * so they don't conflict with typing in search inputs.
 * Activation also yields to controls inside rows, including for ambient listeners.
 * Escape is always available for closing drawers/panels.
 */
export function resolveTableNavAction(
  key: string,
  target: EventTarget | null
): TableNavAction {
  if (key === 'Escape') return 'close';

  if (isFormElement(target)) return null;

  switch (key) {
    case 'ArrowDown':
    case 'j':
      return 'next';
    case 'ArrowUp':
    case 'k':
      return 'prev';
    case 'Home':
      return 'first';
    case 'End':
      return 'last';
    case 'Enter':
      return hasNestedRowControl(target) ? null : 'activate';
    case ' ':
    case 'Spacebar':
      return hasNestedRowControl(target) ? null : 'toggle';
    case 'x':
      return 'select';
    default:
      return null;
  }
}

/**
 * True when the event target is inside an overlay surface that owns its own
 * keyboard navigation — Radix dropdown menu, popover, dialog, an open native
 * `<dialog>`, alert dialog, combobox listbox, etc. Ambient list-level
 * J/K/Arrow handlers should bail out when this returns true so they don't
 * steal keys from the overlay.
 *
 * Form elements are intentionally NOT included here; callers can compose
 * with `isFormElement` if they need to suppress for inputs as well.
 */
export function isInteractiveOverlayTarget(
  target: EventTarget | null
): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      [
        '[role="dialog"]',
        'dialog[open]',
        '[role="alertdialog"]',
        '[role="menu"]',
        '[role="menuitem"]',
        '[role="menubar"]',
        '[role="combobox"][aria-expanded="true"]',
        '[data-radix-popper-content-wrapper]',
        '[data-radix-menu-content]',
        '[data-radix-popover-content]',
        '[data-radix-dialog-content]',
        '[data-radix-alert-dialog-content]',
      ].join(', ')
    )
  );
}
