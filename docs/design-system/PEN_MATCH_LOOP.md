# Pen match loop

Optional parity loop (not an agent ship prerequisite — see
[`INVARIANTS_TO_CODE.md`](./INVARIANTS_TO_CODE.md)). Where locked bindings
exist, production should match committed Pen stills. Any worker can run it:
Claude, Codex or Summer. Tim only locks frames; everything else is the loop's.

## Two verdicts per screen: works and looks right

Every screen carries two verdicts (JOV-17939). **Works** is certification
and still gates deploys. **Looks right** never gates a deploy and is one of
`matches` (an approved, enforced binding in `pen-bindings.json`, with no
live comparison against that approved node failing), `differs` or
`no-design`. Only `matches` passes, and nothing calls a screen verified,
certified or done on works alone.

- `pnpm design:looks-right status` lists every route's verdict.
- The `Design Match / Looks right (ratchet)` job runs on every pull request that
  touches routes, components, bindings or workflows
  (`.github/workflows/design-match.yml`; `ci.yml` has no `pull_request`
  trigger, so its old Pen Diff job never ran) with
  `pnpm design:looks-right check --base origin/main`. It
  reads two JSON files and fails only when a new screen arrives without an
  approved design, a screen that passed stops passing, or
  [`looks-right.baseline.json`](./looks-right.baseline.json) grows. Routes
  already in the baseline never block a merge.
- After binding a screen, `pnpm design:looks-right shrink` drops it from the
  baseline. The baseline never gains a route.
- Production certification prints both verdicts for every Golden Path screen
  in the job summary and in the receipts file under `screens`.
- The Linear lifecycle holds Done for an issue whose title names a bound
  route (or "homepage"), or that declares `validation-required: looks-right`,
  until that screen matches.

Paydown order as each redesign ships: homepage (JOV-16563), `/signup`,
`/start` (JOV-8051), `/[username]` on the phone, then `/pricing`.

## Homepage hero handoff

Chloe owns the JOV-16419 pilot handoff. Tim owns the frame lock. The November
28 founder decision in [#27592](https://github.com/JovieInc/Jovie/pull/27592)
supersedes the November 21 Figma composition decision for this pilot. Any
later change of canonical canvas requires a recorded adoption decision backed
by pilot evidence.

| Stage | Authority and evidence |
| --- | --- |
| Author | The approved picture on main owns composition ([taste sheet](./TASTE.md)). Pen is where reps are drawn. Figma file `9EtbM0FIxqViEJkLJy10qD` supports exploration, token-variable exports, Code Connect and imports. A Figma frame shared for review is a proposal. |
| Approve | Tim selects a Pen reference. The existing `/` binding records Tim's November 8 approval of `home-canonical-v3`. For the 390px hero the bound artifact is the `index.html` entry of `home-canonical-v3`, frame selector `data-section=hero`, with still SHA-256 `b4ddfb89fc4050fbd6b5a8fc706586c6f34578011bd22ce4910de05c86c58c7e`. |
| Implement | The route and hero source are owned in code. The `apps/web/app/(home)/page.tsx` route renders `HomepageStoryHero` from `apps/web/components/homepage/HomepageEditorial.tsx` through `HomepageSpecSections.tsx`. The shared hero identity is registered in `apps/web/data/marketing/componentRegistry.ts`. Code owns tokens, shared variants and behavior. The current CSS/compiler write path emits live values, and `design.tokens.json` is a generated projection. |
| Verify | `pnpm design:pen-refs --route /` resolves the recorded owner and rehashes the committed stills. JOV-6038 owns the editable-to-production round trip. Bind the delivered SHA, matching viewport/state render, and interaction and accessibility results to the approved revision. Preserve JOV-14446 comparator custody. |

The still digest identifies the approved visual reference. An editable native
file revision, save/readback, and production convergence each require their
own evidence. For a Figma bridge artifact record the file key, node ID and
immutable version when available. This pilot's approval receipt identifies
the Pen frame above.

### Write custody

The workspace lock governs editor mutations. Its active `jovie-canonical`
profile points to `jovie-homepage-live.pen` and marks the previous library and
marketing masters as read-only. The conformance manifest still identifies the
prior library profile, with `penWritesAllowed: false` and
`verifiedExport.status: unavailable`. The workspace lock also reports an
unavailable native semantic manifest. These records permit source and still
verification. Live edits require the existing writer lease and the guarded
save and verification path in [the Pen rules](../../.claude/rules/pen.md).
An absent or unreadable lease on the actual editor host leaves live write
custody unverified.

Use the [current control sizing contract](DETAILS.md#buttons) when checking
app controls and standalone CTAs. Measure visibility, hit target and focus
independently.

## One issue

Production certification (`scripts/prod-cert.mjs`, `pen.matches-production`)
files every drifting surface on one Linear issue (remediation key
`prod-looks`). It is rewritten on every run with a drifting surface and closes
itself on the first run where every judged surface matches.

## The loop

1. **Find.** Read the loop issue. Take the surface at the top of the list,
   skipping screens under "Do not change production to match these yet". Their
   manifest entry has a `pairNote`: the design and the capture show different
   things. Fix the pair and remove the note before matching production. An
   entry with `comparable: false` has no approved design of the same page,
   theme and state; it is reported as `not-comparable`, never scored and never
   a pass, until an approved frame is bound.
2. **Load.** `pnpm design:pen-refs --surface <surface>` (or `--route`, or
   no argument to resolve from your diff). Open every still it lists when doing
   touching code. Exit 2 means no locked frame: send Tim a lock request with
   screenshots, and do not design it in code. Exit 1 means a reference is
   broken: repair the binding first.
3. **Fix.** One surface per PR. Change code, never thresholds, stills or
   bindings, to make it match.
4. **Verify.** Render locally and run
   `pnpm design:pen-diff --route <route> --base-url <local url>`. A result
   that does not match the locked stills is not done. Cite the Pen node in the
   PR body (`apps/web/scripts/check-pen-citation.mjs`).
5. **Ship.** The `Design Match / Pen Diff` pull request check (not required yet) renders enforced routes. After deploy,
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
