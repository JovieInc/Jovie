import { describe, expect, it } from 'vitest';
import {
  createHomepageHeroBoard,
  editHomepageHeroBoard,
  homepageHeroBoard,
} from './homepage-hero';

const baselineSha = 'c46463e88907e63313a5c1ab0ae57d3c1704ede9';
const editedSha = 'a'.repeat(40);
const baseline = createHomepageHeroBoard(baselineSha);
const edit = {
  expectedRevision: 1,
  operation: {
    type: 'set-spacing',
    componentId: homepageHeroBoard.componentId,
    spacing: 'compact',
  },
};

describe('homepage hero artboard', () => {
  it('appends a SHA-linked revision and preserves the baseline and frame IDs', () => {
    const result = editHomepageHeroBoard(baseline, edit, editedSha);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);

    expect(result.board.boardId).toBe('homepage-hero');
    expect(homepageHeroBoard.frames.desktop.id).toBe('homepage-hero-desktop');
    expect(homepageHeroBoard.frames.phone.id).toBe('homepage-hero-phone');
    expect(result.board.head).toEqual({
      revision: 2,
      parentRevision: 1,
      restoredFrom: null,
      sourceSha: editedSha,
      spacing: 'compact',
    });
    expect(result.board.history[0]).toBe(baseline.head);
    expect(baseline.history).toHaveLength(1);
    expect(Object.isFrozen(result.board.head)).toBe(true);
    expect(Object.isFrozen(result.board.history)).toBe(true);
  });

  it('rejects a stale edit and restores the original spacing as a new revision', () => {
    const edited = editHomepageHeroBoard(baseline, edit, editedSha);
    if (!edited.ok) throw new Error(edited.reason);
    expect(editHomepageHeroBoard(edited.board, edit, editedSha)).toEqual({
      ok: false,
      reason: 'stale-revision',
    });

    const restored = editHomepageHeroBoard(
      edited.board,
      { expectedRevision: 2, operation: { type: 'restore', revision: 1 } },
      editedSha
    );
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.board.head).toEqual({
      revision: 3,
      parentRevision: 2,
      restoredFrom: 1,
      sourceSha: editedSha,
      spacing: 'default',
    });
    expect(restored.board.history[1]).toBe(edited.board.head);
  });

  it.each([
    { ...edit, operation: { ...edit.operation, spacing: '45px' } },
    { ...edit, operation: { ...edit.operation, componentId: 'gallery' } },
    { ...edit, operation: { ...edit.operation, html: '<div />' } },
    {
      ...edit,
      operation: { ...edit.operation, assetUrl: 'https://example.com' },
    },
    { ...edit, operation: { type: 'publish' } },
    { ...edit, sourceSha: editedSha },
  ])('rejects input outside the contract %#', input => {
    expect(editHomepageHeroBoard(baseline, input, editedSha)).toEqual({
      ok: false,
      reason: 'invalid-edit',
    });
  });

  it('rejects invalid source SHAs, unknown revisions and unchanged spacing', () => {
    expect(() => createHomepageHeroBoard('main')).toThrow();
    expect(editHomepageHeroBoard(baseline, edit, 'main')).toEqual({
      ok: false,
      reason: 'invalid-edit',
    });
    expect(
      editHomepageHeroBoard(
        baseline,
        { expectedRevision: 1, operation: { type: 'restore', revision: 2 } },
        editedSha
      )
    ).toEqual({ ok: false, reason: 'unknown-revision' });
    expect(
      editHomepageHeroBoard(
        baseline,
        { ...edit, operation: { ...edit.operation, spacing: 'default' } },
        editedSha
      )
    ).toEqual({ ok: false, reason: 'unchanged-spacing' });
  });
});
