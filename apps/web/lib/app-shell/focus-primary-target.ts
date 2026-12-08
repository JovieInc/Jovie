import { CHAT_COMPOSER_INPUT_ARIA_LABEL } from '@/components/jovie/chat-composer-copy';
import {
  APP_SHELL_PRIMARY_FOCUS_TARGETS,
  type AppShellPrimaryFocusTargetId,
  PRIMARY_FOCUS_TARGET_ATTR,
} from './primary-focus-registry';

export interface FocusPrimaryTargetOptions {
  /** When true, skip autofocus on text fields (HIG: no unasked mobile keyboard). */
  readonly skipTextOnCoarsePointer?: boolean;
}

function isTextEntry(element: HTMLElement): boolean {
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) {
    const type = (element.type || 'text').toLowerCase();
    return ![
      'button',
      'checkbox',
      'file',
      'hidden',
      'image',
      'radio',
      'submit',
    ].includes(type);
  }
  return element.isContentEditable;
}

function isDestructiveFocusTarget(element: HTMLElement): boolean {
  if (element.getAttribute('data-destructive') === 'true') return true;
  return Boolean(element.closest('[data-destructive="true"]'));
}

function isCoarsePointerEnvironment(doc: Document): boolean {
  const view = doc.defaultView;
  if (!view) return false;
  return view.matchMedia('(pointer: coarse)').matches;
}

function selectorForPrimaryFocusTarget(
  targetId: AppShellPrimaryFocusTargetId
): string {
  if (targetId === APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput) {
    return `[${PRIMARY_FOCUS_TARGET_ATTR}="${targetId}"], textarea[aria-label="${CHAT_COMPOSER_INPUT_ARIA_LABEL}"]`;
  }
  return `[${PRIMARY_FOCUS_TARGET_ATTR}="${targetId}"]`;
}

function queryPrimaryFocusTarget(
  doc: Document,
  targetId: AppShellPrimaryFocusTargetId
): HTMLElement | null {
  const node = doc.querySelector<HTMLElement>(
    selectorForPrimaryFocusTarget(targetId)
  );
  if (!node || isDestructiveFocusTarget(node)) return null;
  if (
    node.hasAttribute('disabled') ||
    node.getAttribute('aria-disabled') === 'true'
  ) {
    return null;
  }
  if (
    node.tabIndex < 0 &&
    !node.matches('textarea, input, select, button, a[href]')
  ) {
    return null;
  }
  return node;
}

/** Focus one declared target if policy allows. Returns whether focus moved. */
export function focusPrimaryTarget(
  doc: Document,
  targetId: AppShellPrimaryFocusTargetId,
  options: FocusPrimaryTargetOptions = {}
): boolean {
  const element = queryPrimaryFocusTarget(doc, targetId);
  if (!element) return false;

  const skipTextOnCoarsePointer = options.skipTextOnCoarsePointer ?? true;
  if (
    skipTextOnCoarsePointer &&
    isTextEntry(element) &&
    isCoarsePointerEnvironment(doc)
  ) {
    return false;
  }

  element.focus({ preventScroll: true });
  return doc.activeElement === element;
}
