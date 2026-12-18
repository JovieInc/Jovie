import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyGreenSourceDraft } from '../auto-ready-green-drafts.mjs';
import { CAPY_PR_AUTHOR, ON_GREEN_WRITERS } from '../auto-ready-provenance.mjs';
import { draft } from './fixtures/green-source-test-helpers.mjs';

// Capy may not merge or enable auto-merge itself, so its drafts ship only
// through the green-source path, behind every gate a trusted writer meets.
describe('Capy as an on-green writer', () => {
  const capy = overrides =>
    classifyGreenSourceDraft(
      draft({ authorLogin: CAPY_PR_AUTHOR, body: 'Capy draft.', ...overrides })
    );

  it('lists the exact Capy App login', () => {
    assert.ok(ON_GREEN_WRITERS.includes('capy-ai[bot]'));
  });

  it('ships a green, clean Capy draft without a receipt', () => {
    assert.equal(capy().reason, 'green-source-clean');
  });

  it('keeps park, holds and merge-state gates', () => {
    assert.equal(
      capy({ body: 'Capy draft.\n<!-- jovie-auto-ready: park -->' }).reason,
      'writer-parked'
    );
    assert.deepEqual(capy({ labels: ['hold'] }), {
      eligible: false,
      reason: 'held',
    });
    assert.deepEqual(capy({ mergeStateStatus: 'BLOCKED' }), {
      eligible: false,
      reason: 'mergeStateStatus:BLOCKED',
    });
  });

  it('does not trust a look-alike user login', () => {
    assert.equal(
      classifyGreenSourceDraft(draft({ authorLogin: 'capy-ai', body: 'x' }))
        .eligible,
      false
    );
  });
});
