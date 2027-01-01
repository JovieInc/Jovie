# Review bar

Applies to every reviewer of a Jovie pull request: Codex code review,
CodeRabbit, Sentry Seer, and any agent asked to review.

## Report a finding only when all three hold

1. **It blocks a release (P0 or P1).** Data loss or corruption, wrong auth,
   billing or entitlements, a security hole, a crash or dead end on the Golden
   Path, or a regression a customer would hit.
2. **It can happen in practice.** Name the input or state the app accepts that
   triggers it: the route, form field, API payload or database row. Inputs that
   validation, types or the schema already reject are out of scope.
3. **It carries evidence.** Repro steps or a failing test, expected versus
   actual, and the file and line.

## Don't report

Style, naming, refactors, missing tests on their own, P2 and P3 nits, and
"could be null" or "could race" without a reachable path. If they matter, put
them in one summary comment, not in review threads.

## For the writer

A P0 or P1 finding with evidence is yours: fix it, or reply with the guard that
makes it unreachable, then resolve the thread. A finding without evidence may be
resolved without a fix; reply "no repro" so the reason is on record.

## Agent PRs (JOV-18433)

Review PRs built by **another model family**, never your own session or model.
Each agent PR carries `Builder-model:` and `Builder-family:` (see `pnpm pr:open`);
a missing field fails the required **Cross-Family Review Gate** once that check
is on the branch ruleset. An advisory metadata step may still log gaps earlier.

- **Reviewer:** automation picks a reviewer whose family differs from the
  builder's. If no other family is available on included capacity, record
  `Review-pending: review pending: no other family` and let deterministic checks
  decide. Never fall back to self-review.
- **Reproduction:** a finding counts as a defect only with a failing command and
  output, a failing test, or a run link. Findings without one are **notes**, not
  blockers.
- **Rounds:** at most two review rounds (`Review-round:` in the PR body). After
  round two, open one follow-up Linear issue for remaining notes or disputed
  items and proceed on required checks.

Review automation prompt:

> Review PRs built by another model family. Never review your own session or
> model. Report a release-blocking defect only with its reproduction. Findings
> without reproduction are notes, not blockers. Finish within two review rounds;
> after round two, open one follow-up Linear issue and let deterministic checks
> decide merge.

Cross-family approval uses the structured attestation in
[docs/agents/cross-family-review-attestation.md](agents/cross-family-review-attestation.md),
not PR body claims. Merge still requires every required check (see
[PR flow](PR_FLOW.md)).
