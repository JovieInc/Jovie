declare const chrome: ChromeGlobal | undefined;

import {
  type AdapterTarget,
  findAdapterForHost,
  getActiveEditableElement,
  getMatchingTarget,
} from './content-adapters';
import {
  type FieldMutationResult,
  normalizePageUrl,
  type PageDocument,
} from './page-binding';

type TextControl = HTMLInputElement | HTMLTextAreaElement;
type FieldResult = FieldMutationResult['fields'][number];
const TEXT_INPUT_TYPES = ['text', 'search', 'tel', 'url', 'email'];

interface FillField {
  readonly target: AdapterTarget;
  readonly value: string;
  readonly restore?: UndoField;
}

type AutofillField = {
  readonly label: string;
  readonly value: string;
};

interface UndoField {
  readonly target: AdapterTarget;
  readonly element: TextControl;
  readonly previousValue: string;
  readonly expectedValue: string;
  edited: boolean;
}

let documentToken = crypto.randomUUID();
let undoSnapshot: {
  readonly token: string;
  readonly pageUrl: string;
  readonly fields: readonly UndoField[];
} | null = null;

window.addEventListener('pagehide', () => {
  documentToken = crypto.randomUUID();
  undoSnapshot = null;
});

document.addEventListener(
  'input',
  event => {
    if (!event.isTrusted) return;
    const field = undoSnapshot?.fields.find(
      entry => entry.element === event.target
    );
    if (field) field.edited = true;
  },
  { capture: true }
);

function matchesDocument(value: unknown): value is PageDocument {
  const page = value as Partial<PageDocument> | null;
  return (
    page?.documentToken === documentToken &&
    !!page.pageUrl &&
    page.pageUrl === normalizePageUrl(window.location.href)
  );
}

function setInputValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (setter) {
    setter.call(element, value);
  } else {
    element.value = value;
  }
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function insertIntoInput(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  const previousValue = element.value;
  const start = element.selectionStart ?? element.value.length;
  const end = element.selectionEnd ?? start;
  const nextValue =
    element.value.slice(0, start) + value + element.value.slice(end);
  if (nextValue === previousValue) return false;
  setInputValue(element, nextValue);
  const caretPosition = start + value.length;
  if (element.selectionStart !== null) {
    element.setSelectionRange(caretPosition, caretPosition);
  }
  return element.isConnected && element.value !== previousValue;
}

function insertIntoContentEditable(element: HTMLElement, value: string) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;

  const range = selection.getRangeAt(0);
  if (!element.contains(range.commonAncestorContainer)) return false;
  const previousValue = element.textContent;
  range.deleteContents();
  range.insertNode(document.createTextNode(value));
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  return element.isConnected && previousValue !== element.textContent;
}

function isReactSelectInput(element: HTMLElement): boolean {
  return (
    element instanceof HTMLInputElement &&
    (element.id.startsWith('react-select-') ||
      !!element.closest(
        '[class*="AsyncDropdown"], [class*="react-select"], [class*="__control"]'
      ))
  );
}

function isWritableTextControl(
  element: HTMLElement,
  target: AdapterTarget
): element is TextControl {
  if (element instanceof HTMLInputElement) {
    const types = target.inputTypes ?? TEXT_INPUT_TYPES;
    if (!types.includes(element.type) || isReactSelectInput(element))
      return false;
  } else if (!(element instanceof HTMLTextAreaElement)) {
    return false;
  }
  return (
    !element.readOnly &&
    !element.matches(':disabled') &&
    element.getAttribute('aria-disabled') !== 'true'
  );
}

function handleInsertMessage(message?: {
  value: unknown;
  adapterId: unknown;
  targetLabel: unknown;
}) {
  const adapter = findAdapterForHost(window.location.hostname);
  if (!adapter) {
    return {
      ok: false,
      error: 'This page is not wired for Jovie inserts yet.',
    };
  }

  const targetElement = getActiveEditableElement(document);
  const target = getMatchingTarget(adapter, targetElement);
  if (!target || !targetElement) {
    return { ok: false, error: 'Focus a supported field before inserting.' };
  }

  const textControl = isWritableTextControl(targetElement, target);
  const editable =
    target.allowContentEditable && targetElement.isContentEditable;
  if (!textControl && !editable) {
    return { ok: false, error: 'Focus a supported field before inserting.' };
  }
  if (message) {
    if (
      message.adapterId !== adapter.id ||
      message.targetLabel !== target.label ||
      typeof message.value !== 'string' ||
      !message.value
    ) {
      return {
        ok: false,
        error: 'The focused field changed. Preview the insert again.',
      };
    }
    const written = textControl
      ? insertIntoInput(targetElement, message.value)
      : insertIntoContentEditable(targetElement, message.value);
    if (!written) return { ok: false, error: 'The field was not changed.' };
  }

  return {
    ok: true,
    adapterId: adapter.id,
    targetLabel: target.label,
  };
}

function changeField(element: TextControl, value: string) {
  const previous = element.value;
  try {
    setInputValue(element, value);
    return element.isConnected && element.value !== previous;
  } catch {
    return false;
  }
}

function resultFor(
  fields: readonly FieldResult[],
  error = 'No supported fields were changed.'
): FieldMutationResult {
  const appliedCount = fields.filter(
    field => field.status === 'written'
  ).length;
  return {
    ok: appliedCount > 0,
    appliedCount,
    skippedCount: fields.length - appliedCount,
    fields,
    ...(appliedCount ? {} : { error }),
  };
}

function handleBulkInsertMessage(
  page: PageDocument,
  fields: readonly FillField[]
): FieldMutationResult {
  const changes: UndoField[] = [];
  const results: FieldResult[] = [];
  const seen = new Set<TextControl>();
  for (const { target, value, restore } of fields) {
    const { selector } = target;
    const candidates = restore
      ? [restore.element]
      : document.querySelectorAll<HTMLElement>(selector);
    const element = candidates.length === 1 ? candidates[0] : null;
    if (
      !matchesDocument(page) ||
      !element?.isConnected ||
      !isWritableTextControl(element, target) ||
      seen.has(element) ||
      (restore &&
        (restore.edited ||
          !element.matches(selector) ||
          element.value !== restore.expectedValue))
    ) {
      results.push({ selector, status: 'skipped' });
      continue;
    }

    seen.add(element);
    const previousValue = element.value;
    if ((!restore && !value) || previousValue === value) {
      results.push({ selector, status: 'skipped' });
      continue;
    }

    if (changeField(element, value) && (!restore || element.value === value)) {
      if (!restore) {
        changes.push({
          target,
          element,
          previousValue,
          expectedValue: element.value,
          edited: false,
        });
      }
      results.push({ selector, status: 'written' });
    } else {
      results.push({ selector, status: 'failed' });
    }
  }

  const result = resultFor(results);
  if (!changes.length) return result;

  const token = crypto.randomUUID();
  undoSnapshot = { token, pageUrl: page.pageUrl, fields: changes };
  return { ...result, undoToken: token };
}

function undoFill(page: PageDocument, token: string): FieldMutationResult {
  const snapshot = undoSnapshot;
  if (
    !snapshot ||
    snapshot.token !== token ||
    snapshot.pageUrl !== page.pageUrl
  ) {
    return resultFor([], 'This autofill is no longer available to undo.');
  }
  undoSnapshot = null;

  return handleBulkInsertMessage(
    page,
    snapshot.fields.map(restore => ({
      target: restore.target,
      value: restore.previousValue,
      restore,
    }))
  );
}

const LABEL_ALIASES: ReadonlyMap<string, readonly string[]> = new Map([
  ['project name', ['release title']],
  ['project code', ['release title']],
  ['project artist', ['artist name', 'display name']],
  ['song title', ['release title']],
]);

function slugifyForCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20);
}

function findFieldForTarget(
  targetLabel: string,
  fields: readonly AutofillField[]
): AutofillField | null {
  const lower = targetLabel.toLowerCase();
  const direct = fields.find(f => f.label.toLowerCase() === lower);
  if (direct) return direct;

  const aliases = LABEL_ALIASES.get(lower);
  if (!aliases) return null;

  for (const alias of aliases) {
    const match = fields.find(f => f.label.toLowerCase() === alias);
    if (match) return match;
  }
  return null;
}

function handleAutofillMessage(
  page: PageDocument,
  fields: readonly AutofillField[]
) {
  const adapter = findAdapterForHost(window.location.hostname);
  if (!adapter) return resultFor([], 'This page does not support autofill.');
  const selectorFields: FillField[] = [];
  for (const target of adapter.targets) {
    const field = findFieldForTarget(target.label, fields);
    if (field) {
      const value =
        target.label.toLowerCase() === 'project code'
          ? slugifyForCode(field.value)
          : field.value;
      selectorFields.push({ target, value });
    }
  }

  if (!selectorFields.length) {
    return resultFor([], 'No Jovie fields match this form.');
  }
  return handleBulkInsertMessage(page, selectorFields);
}

function isAutofillField(value: unknown): value is AutofillField {
  const field = value as Partial<AutofillField> | null;
  return typeof field?.label === 'string' && typeof field.value === 'string';
}

chrome?.runtime?.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return;
  const {
    type,
    document: page,
    fields,
    undoToken,
    value,
    adapterId,
    targetLabel,
  } = message as Record<string, unknown>;

  if (type === 'jovie:get-document') {
    const pageUrl = normalizePageUrl(window.location.href);
    sendResponse({ ok: pageUrl !== null, documentToken, pageUrl });
    return;
  }

  if (type === 'jovie:get-insert-preview' && page === undefined) {
    sendResponse(handleInsertMessage());
    return;
  }

  if (!matchesDocument(page)) {
    sendResponse(resultFor([], 'The active document changed.'));
    return;
  }
  if (
    type === 'jovie:autofill' &&
    Array.isArray(fields) &&
    fields.every(isAutofillField)
  ) {
    sendResponse(handleAutofillMessage(page, fields));
  } else if (type === 'jovie:undo' && typeof undoToken === 'string') {
    sendResponse(undoFill(page, undoToken));
  } else if (type === 'jovie:get-insert-preview') {
    sendResponse(handleInsertMessage());
  } else if (type === 'jovie:insert-text') {
    sendResponse(handleInsertMessage({ value, adapterId, targetLabel }));
  }
});
