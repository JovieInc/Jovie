# Documentation ownership and parity

The repository owns README/AGENTS, local manifests, runtime declarations and
release workflows. [The portable company contract](company/REPOSITORY_SOURCE_CONTRACT.md)
is shared source policy; it does not change the local stack or release gates.

`repository-docs.json` selects source-owned entry points, runtime pins,
generated output and immutable shared imports. CI builds the
[repository source map](REPOSITORY_SOURCES.md) from the checkout. Review
related prose when sources change, without committing a snapshot.
Read manifests directly; workflow prose ownership stays with `.github/workflows/README.md` and
`docs/PR_FLOW.md`.
This is source evidence, not proof of deployment, current credentials or runtime.

From the repository root (Python 3.9+; no network or secrets):

```sh
bash .github/scripts/repository-docs-ratchet.sh
```

Shared-file edits belong in
the canonical repository named by each import, followed by a reviewed full Git
revision and SHA-256 update. From the reviewed JovieInc/ci tooling checkout:

```sh
python3 scripts/repository_docs.py --root /path/to/this-repo --write \
  --upstream JovieInc/ci=/path/to/ci \
  --upstream JovieInc/Jovie=/path/to/Jovie
```

The default check verifies local copies against declared hashes offline. It does
not claim that upstream pins are latest. Update-time Git readback verifies the
exact upstream bytes. Only listed imports and generated output are written;
README/AGENTS remain local. Review changes in a separate PR per repository.
Revert the consumer commit to restore its previous pin; siblings remain usable.

CI runs the same deterministic parity tests and coverage as shared tooling, then
checks the local projection in shadow. No new required gate or branch protection
is added. Existing required checks remain enforced. JOV-6607 tracks qualification;
JOV-6555 owns shared-CI release distribution and updater integration. Promote only
with representative ship samples, correctness/pass rate, p95, throughput/cost,
failure isolation, an accountable owner and tested rollback. No approved numeric
promotion threshold is implied. No scheduler, new bot or paid service is added.

## Top-map document reviews

`pnpm doc:freshness:check` also checks every Markdown document linked directly
from `AGENTS.md`, the router itself, and every scoped rule under `.claude/rules`.
`CLAUDE.md` is a symlink to it. The lint derives that set on every
run and audits an exact match with `documentReviews` in
`docs/doc-freshness-registry.json`. Findings are emitted as nonblocking
`jovie-document-review-qualification/v1` receipts, including audit duration.
Broken links, map-budget violations and stored freshness stamps block. New review
findings do not change the exit code before promotion.

Each entry names its existing CODEOWNERS owner, a specific reviewed contract,
and local source paths. JSON pointers and
Markdown sections bind only the relevant source facts; whole package manifests
and workflows are rejected to preserve the high-churn boundary above. Scalar
`documentValue` claims additionally require the selected source and prose to
agree. Missing sources, missing ownership and conflicting scalar claims are
reported for review. Keep each claim and selector specific to the document's job.
The existing Structural Contract runs the lint, and the existing scripts test
selector exercises missing/drifting review failures. No new job or service runs.

These bindings detect when a source review must happen; they do not mechanically
prove every sentence true, certify runtime, or renew a harness exception.
Historical sections and live facts still require their dated/runtime evidence.
H-EX-03 no longer covers committed freshness stamps. CI derives that evidence.
Tim renewed it to 2027-01-05 only for the owner and source qualification
findings listed in JOV-7354. The invalid source on `.claude/rules/code-style.md`
is closed. The 13 unmapped reviews sat outside the derived top map, so they are
removed rather than linked into `AGENTS.md`. 17 missing reviews remain.
Qualification does not block, and findings outside that list are not covered.
