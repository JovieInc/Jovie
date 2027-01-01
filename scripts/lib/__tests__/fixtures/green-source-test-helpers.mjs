import {
  buildWriterProofReceipt,
  renderWriterProofReceipt,
} from '../../writer-owned-pr-promotion.mjs';

export const GREEN_SOURCE_HEAD = 'a'.repeat(40);
export const GREEN_SOURCE_OTHER = 'b'.repeat(40);
export const GREEN_SOURCE_OUTSIDE = 'outside-contributor';

export function writerBody(
  prNumber = 18001,
  headSha = GREEN_SOURCE_HEAD,
  writerLogin = 'itstimwhite'
) {
  return renderWriterProofReceipt(
    buildWriterProofReceipt({
      issueId: 'JOV-8355',
      prNumber,
      headSha,
      writerLogin,
      requiredTests: 'passed: managed regression tests',
      reviewSweep: 'complete: review sweep',
      ticketEvidence: 'attached: issue evidence',
      prEvidence: 'attached: current-head evidence',
    })
  );
}

export function greenChecks(overrides = []) {
  return [
    { name: 'PR Ready', bucket: 'pass', state: 'SUCCESS' },
    { name: 'Migration Guard', bucket: 'pass', state: 'SUCCESS' },
    { name: 'Fork PR Gate', bucket: 'pass', state: 'SUCCESS' },
    { name: 'PR Size Guard', bucket: 'pass', state: 'SUCCESS' },
    { name: 'check-vercel-function-size', bucket: 'pass', state: 'SUCCESS' },
    { name: 'Company guards', bucket: 'pass', state: 'SUCCESS' },
    { name: 'Cross-Family Review Gate', bucket: 'pass', state: 'SUCCESS' },
    ...overrides,
  ];
}

export function draft(overrides = {}) {
  return {
    prNumber: 18001,
    state: 'OPEN',
    draft: true,
    baseRefName: 'main',
    headSha: GREEN_SOURCE_HEAD,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    labels: [],
    title: 'fix(ci): restore green-source undraft',
    branch: 'cursor/auto-ready-green-drafts-eaa1',
    checks: greenChecks(),
    authorLogin: 'itstimwhite',
    body: writerBody(overrides.prNumber ?? 18001),
    ...overrides,
  };
}

export function listed(overrides = {}) {
  return {
    number: 20874,
    isDraft: true,
    baseRefName: 'main',
    headRefName: 'codex/some-fix',
    title: 'fix: something',
    labels: [],
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    ...overrides,
  };
}
