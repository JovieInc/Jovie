import { beforeEach, describe, expect, it } from 'vitest';
import {
  DOCUMENT_DRAFT_KEY_PREFIX,
  editorStatusLabel,
  readDocumentDraft,
} from './types';

const ID = 'doc-1';
const edit = {
  title: 'Draft',
  kind: 'script',
  content: { type: 'doc', content: [{ type: 'paragraph' }] },
  plainText: 'Beat',
  baseRevision: 3,
};
const store = new Map<string, string>();

describe('readDocumentDraft', () => {
  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: { getItem: (key: string) => store.get(key) ?? null },
    });
  });

  const save = (value: unknown) =>
    store.set(`${DOCUMENT_DRAFT_KEY_PREFIX}${ID}`, JSON.stringify(value));

  it('restores a complete edit and its claim', () => {
    save({ ...edit, claimText: 'Fact', claimKind: 'opinion' });
    const draft = readDocumentDraft(ID);
    expect(draft.edit).toMatchObject(edit);
    expect(draft.claim).toMatchObject({
      claimText: 'Fact',
      claimKind: 'opinion',
    });
  });

  it.each([
    ['revision 0', { baseRevision: 0 }],
    ['a text revision', { baseRevision: '3' }],
    ['an unknown kind', { kind: 'memo' }],
    ['no title', { title: undefined }],
    ['no plain text', { plainText: undefined }],
    ['invalid content', { content: 'Beat' }],
  ])('drops an edit with %s but keeps the claim', (_label, change) => {
    save({ ...edit, ...change, claimText: 'Fact', claimKind: 'rumour' });
    const draft = readDocumentDraft(ID);
    expect(draft.edit).toBeNull();
    expect(draft.claim.claimText).toBe('Fact');
    expect(draft.claim.claimKind).toBeUndefined();
  });

  it('ignores malformed, null and missing drafts', () => {
    const empty = { edit: null, claim: {} };
    expect(readDocumentDraft(ID)).toEqual(empty);
    save(null);
    expect(readDocumentDraft(ID)).toEqual(empty);
    store.set(`${DOCUMENT_DRAFT_KEY_PREFIX}${ID}`, '{');
    expect(readDocumentDraft(ID)).toEqual(empty);
  });
});

describe('editorStatusLabel', () => {
  it('describes the idle document by whether it has changes', () => {
    expect(editorStatusLabel('idle', true)).toBe('Unsaved changes');
    expect(editorStatusLabel('idle', false)).toBe('Private document');
    expect(editorStatusLabel('saved', true)).toBe('Saved as a new revision');
  });
});
