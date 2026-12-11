// The fleet-rules-evidence run row PR Ready's gate decides on, shared by the
// cases that drive the real step. Kept out of pr-fleet-rules.test.mjs so that
// file stays inside its shrink-only size budget.
export const PR_READY_EVIDENCE_ROW = Object.freeze({
  path: '.github/workflows/fleet-rules-evidence.yml',
  display_title: 'fleet-rules #42 base=main',
  head_branch: 'dependabot/example',
  head_repository: { id: 1 },
  created_at: '2026-10-29T01:00:00Z',
  id: 42,
  head_sha: 'a'.repeat(40),
  status: 'completed',
  conclusion: 'success',
  html_url: 'https://github.com/o/r/actions/runs/42',
});
