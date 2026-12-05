# Pen match loop

Pen is the master design canvas (`DESIGN.md`). This loop makes production
match the locked Pen frames and keeps it matching. Any worker can run it:
Claude, Codex or Summer. Tim only locks frames; everything else is the loop's.

## One issue

Production certification (`scripts/prod-cert.mjs`, `pen.matches-production`)
files every drifting surface on one Linear issue (remediation key
`prod-looks`). It is rewritten on every run with a drifting surface and closes
itself on the first run where every judged surface matches.

## The loop

1. **Find.** Read the loop issue. Take the surface at the top of the list.
2. **Load.** `pnpm design:pen-refs --surface <surface>` (or `--route`, or
   no argument to resolve from your diff). Open every still it lists before
   touching code. Exit 2 means no locked frame: send Tim a lock request with
   screenshots, and do not design it in code. Exit 1 means a reference is
   broken: repair the binding first.
3. **Fix.** One surface per PR. Change code, never thresholds, stills or
   bindings, to make it match.
4. **Verify.** Render locally and run
   `pnpm design:pen-diff --route <route> --base-url <local url>`. A result
   that does not match the locked stills is not done. Cite the Pen node in the
   PR body (`apps/web/scripts/check-pen-citation.mjs`).
5. **Ship.** Required CI includes Pen Diff for enforced routes. After deploy,
   the next production certification either closes the surface's row or
   keeps it, which sends the work back to step 2.
6. **Learn.** A surface that a merged fix did not close is a failure case.
   Record it in `design-learning-ledger.jsonl` (lifecycle in
   `DESIGN_LEARNING_LEDGER.md`), and when the same miss recurs, add it as a
   seeded drift case in `scripts/invariants/pen-diff-lib.test.mjs` so the
   gate catches it before merge next time.
7. **Promote or roll back.** A change to the loop itself (comparator,
   thresholds, refs tool, agent prompts) is promoted only when it still fails
   every seeded drift case and passes every known match, so it beats the
   current baseline. A fix that makes another surface stop matching is
   reverted, not patched forward.
8. **Stand down.** When the issue closes, the loop goes quiet until the next
   drift.

## What stays Tim's

Which frame is locked for a route or surface, and any taste call between two
frames. Bring those as one question with screenshots of both.
