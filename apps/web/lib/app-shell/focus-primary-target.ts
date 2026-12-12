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
  let node: HTMLElement | null = element;
  while (node) {
    if (node.getAttribute('data-destructive') === 'true') return true;
    node = node.parentElement;
  }
  return false;
}

function isCoarsePointerEnvironment(doc: Document): boolean {
  const view = doc.defaultView;
  if (!view) return false;
  return view.matchMedia('(pointer: coarse)').matches;
}

function findDeclaredPrimaryFocusTarget(
  doc: Document,
  targetId: AppShellPrimaryFocusTargetId
): HTMLElement | null {
  for (const node of doc.getElementsByTagName('*')) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.getAttribute(PRIMARY_FOCUS_TARGET_ATTR) !== targetId) continue;
    return node;
  }
  if (targetId === APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput) {
    for (const node of doc.getElementsByTagName('textarea')) {
      if (node.getAttribute('aria-label') === CHAT_COMPOSER_INPUT_ARIA_LABEL) {
        return node;
      }
    }
  }
  return null;
}

function isNativelyFocusable(element: HTMLElement): boolean {
  const tag = element.tagName;
  return (
    tag === 'TEXTAREA' ||
    tag === 'INPUT' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    (tag === 'A' && element.hasAttribute('href'))
  );
}

function queryPrimaryFocusTarget(
  doc: Document,
  targetId: AppShellPrimaryFocusTargetId
): HTMLElement | null {
  const node = findDeclaredPrimaryFocusTarget(doc, targetId);
  if (!node || isDestructiveFocusTarget(node)) return null;
  if (
    node.hasAttribute('disabled') ||
    node.getAttribute('aria-disabled') === 'true'
  ) {
    return null;
  }
  if (node.tabIndex < 0 && !isNativelyFocusable(node)) {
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
