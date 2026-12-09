// @vitest-environment-options {"url":"https://workstation.awal.com/projects/new"}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FieldMutationResult, PageDocument } from './page-binding';

type Listener = Parameters<ChromeRuntimeApi['onMessage']['addListener']>[0];
const basePath = '/projects/new';
const formFields = `
  <input placeholder="Project name" value="Original title">
  <input placeholder="Project code" value="ORIGINAL">
`;

let listener: Listener;
let activeDocument: PageDocument;

function send<Response>(message: Record<string, unknown>) {
  let response: unknown;
  listener(message, {}, value => {
    response = value;
  });
  return response as Response;
}

function fill() {
  return send<FieldMutationResult>({
    type: 'jovie:autofill',
    document: activeDocument,
    fields: [
      { label: 'Release Title', value: 'New title' },
      { label: 'Artist Name', value: 'A musician' },
    ],
  });
}

function undo(token: string | undefined, page = activeDocument) {
  return send<FieldMutationResult>({
    type: 'jovie:undo',
    document: page,
    undoToken: token,
  });
}

function fieldValue(placeholder: string) {
  return document.querySelector<HTMLInputElement>(
    `input[placeholder="${placeholder}"]`
  )?.value;
}

beforeEach(async () => {
  vi.resetModules();
  window.history.replaceState(null, '', basePath);
  document.body.innerHTML = '';
  vi.stubGlobal('chrome', {
    runtime: {
      onMessage: {
        addListener: (nextListener: Listener) => {
          listener = nextListener;
        },
      },
    },
  });
  await import('./content');
  activeDocument = send<PageDocument>({ type: 'jovie:get-document' });
});

afterEach(() => vi.unstubAllGlobals());

describe('content script autofill and Undo', () => {
  it('rejects zero writes for missing, disabled, and non-reversible fields', () => {
    document.body.innerHTML = `
      <input placeholder="Project name" disabled value="Do not touch">
      <input id="react-select-artist" value="Search">
    `;
    expect(fill()).toMatchObject({
      ok: false,
      appliedCount: 0,
      skippedCount: 3,
      fields: [
        { status: 'skipped' },
        { status: 'skipped' },
        { status: 'skipped' },
      ],
    });
    expect(fieldValue('Project name')).toBe('Do not touch');
    expect(
      document.querySelector<HTMLInputElement>('#react-select-artist')?.value
    ).toBe('Search');
  });

  it('skips an unchanged value and reports when the page rejects a write', () => {
    document.body.innerHTML = `<input placeholder="Project name" value="New title">
      <input placeholder="Project code" value="ORIGINAL">`;
    const input = document.querySelector<HTMLInputElement>(
      '[placeholder="Project code"]'
    );
    input?.addEventListener('input', () => {
      input.value = 'ORIGINAL';
    });
    expect(fill()).toMatchObject({
      ok: false,
      appliedCount: 0,
      skippedCount: 3,
      fields: [
        { status: 'skipped' },
        { status: 'failed' },
        { status: 'skipped' },
      ],
    });
  });

  it('reports a partial fill with an Undo token for written fields only', () => {
    document.body.innerHTML = `
      <input placeholder="Project name" value="Original title">
      <input placeholder="Project code" readonly value="ORIGINAL">
    `;
    const result = fill();
    expect(result).toMatchObject({
      ok: true,
      appliedCount: 1,
      skippedCount: 2,
    });
    expect(fieldValue('Project name')).toBe('New title');
    expect(fieldValue('Project code')).toBe('ORIGINAL');
    expect(undo(result.undoToken)).toMatchObject({
      ok: true,
      appliedCount: 1,
      skippedCount: 0,
    });
    expect(fieldValue('Project name')).toBe('Original title');
  });

  it('skips a user-edited field and restores untouched values on the original node', () => {
    document.body.innerHTML = formFields;
    const result = fill();
    expect(result).toMatchObject({
      ok: true,
      appliedCount: 2,
      skippedCount: 1,
    });
    const name = document.querySelector<HTMLInputElement>(
      '[placeholder="Project name"]'
    );
    if (!name) throw new Error('Missing field fixture');
    name.value = 'My edit';
    expect(undo(result.undoToken)).toMatchObject({
      ok: true,
      appliedCount: 1,
      skippedCount: 1,
    });
    expect(name.value).toBe('My edit');
    expect(fieldValue('Project code')).toBe('ORIGINAL');
    expect(undo(result.undoToken).ok).toBe(false);
  });

  it('does not undo an identical-looking replacement input', () => {
    document.body.innerHTML = formFields;
    const result = fill();
    const name = document.querySelector<HTMLInputElement>(
      '[placeholder="Project name"]'
    );
    if (!name) throw new Error('Missing field fixture');
    name.replaceWith(name.cloneNode());
    expect(undo(result.undoToken)).toMatchObject({
      ok: true,
      appliedCount: 1,
      skippedCount: 1,
    });
    expect(fieldValue('Project name')).toBe('New title');
  });

  it('rejects a different document token, a different URL, and a cross-route replay', () => {
    document.body.innerHTML = formFields;
    const result = fill();
    expect(
      undo(result.undoToken, {
        ...activeDocument,
        documentToken: 'different-tab-or-reload',
      }).ok
    ).toBe(false);
    window.history.replaceState(null, '', `${basePath}?draft=2`);
    expect(undo(result.undoToken).ok).toBe(false);
    const nextDocument = send<PageDocument>({ type: 'jovie:get-document' });
    expect(undo(result.undoToken, nextDocument).ok).toBe(false);
    expect(fieldValue('Project name')).toBe('New title');
  });
});
