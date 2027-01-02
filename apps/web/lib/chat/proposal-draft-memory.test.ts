import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readProposalDraft,
  rememberProposalDraft,
} from './proposal-draft-memory';

describe('proposal draft memory', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.sessionStorage?.clear();
  });

  it('keeps the edit and the way back apart, per proposal', () => {
    rememberProposalDraft('a', { text: 'Mine' });
    rememberProposalDraft('a', { replaced: { before: 'Old', saved: 'Mine' } });
    expect(readProposalDraft('a')).toEqual({
      text: 'Mine',
      replaced: { before: 'Old', saved: 'Mine' },
    });
    expect(readProposalDraft('b')).toEqual({});

    rememberProposalDraft('a', { replaced: undefined });
    expect(readProposalDraft('a')).toEqual({ text: 'Mine' });
  });

  it('ignores a missing id, damaged entries and blocked storage', () => {
    rememberProposalDraft(undefined, { text: 'x' });
    expect(globalThis.sessionStorage).toHaveLength(0);

    for (const raw of ['{', '7', '{"text":1,"replaced":{"before":"a"}}']) {
      globalThis.sessionStorage.setItem('jovie:chat-proposal-draft:v1:a', raw);
      expect(readProposalDraft('a')).toEqual({});
    }

    vi.stubGlobal('sessionStorage', undefined);
    rememberProposalDraft('a', { text: 'x' });
    expect(readProposalDraft('a')).toEqual({});
  });
});
