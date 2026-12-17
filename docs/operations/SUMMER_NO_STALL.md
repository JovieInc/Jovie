# Summer PR no-stall ownership

Status: **policy locked** (Summer owns continuous reclaim; Cursor Projects do not)

Owner: Summer (company governor). Factory drain remains Symphony → Gem.
Executable: [`scripts/summer/pr-no-stall.mjs`](../../scripts/summer/pr-no-stall.mjs)
Workflow: [`.github/workflows/summer-pr-no-stall.yml`](../../.github/workflows/summer-pr-no-stall.yml)

## Decision

Open Jovie PRs must not stall because a Cursor cloud agent finished IDLE, a
queue-breaker `lane-fix-red` hold never saw a new head, or auto-ready never
fired. **Summer** continuously inventories and reclaims those orphans through
existing enroll / breaker / draft-ready paths.

A standing Cursor Project is **not** the watchdog. Projects remain an optional
accelerator under Summer's Cursor Projects policy (when present on main);
they never replace this duty.

## Failure class

Admission deadlock:

1. PR is ready (not draft) and required PR-time checks are green / mergeable.
2. `lane-fix-red` remains (usually `jovie-bot` queue-breaker hold).
3. Merge Queue Green Enroll will not admit while the label remains.
4. Relay clear only removes relay-applied (`github-actions[bot]`) reds.
5. Breaker release requires a **new head** (or superseded/shared evidence).
6. The Cursor/Gem owner went IDLE without pushing → permanent stall.

Secondary: draft + `lane-fix-green`/`lane-fix-stale` with idle owner; ready
agent PR idle without enroll progress.

## Summer duty

On every closure-health / bottleneck / catch-up turn that touches shipping:

1. Read or run `node scripts/summer/pr-no-stall.mjs --json`.
2. For `admission-deadlock`: reclaim with a bounded empty-head bump (or ensure
   the Summer workflow did), then let breaker release + green-enroll run.
3. For `draft-green-stale`: mark ready via existing auto-ready / `pnpm pr:open`
   writer proof — do not invent a second promoter.
4. For `tim-or-hold` (`hold`, `needs-outside-review`, `big-pr`, …): leave for Tim.
5. Never push `main`. Never open a Cursor Project solely to drain orphans.

## Triage a portfolio delegation stall

A `queued-in-todo:no-owner-yet` alert means the selected Linear issue was
still unstarted at observation time. The delegation SLO is 15 minutes from
selection to In Progress with an owner. Check the current state and assignee
of the **linked work issue** before routing the alert.

- **Done or canceled:** Record the current state on the alert. Leave the work
  issue in its terminal state.
- **In Progress with an owner:** Route any remaining delivery problem to that
  owner. Board state alone does not establish that a worker accepted the task.
- **Todo or In Progress without an owner:** Route the handoff to an authorized
  pickup agent or coordinator. Verify In Progress and an assignee on the
  linked issue after pickup.
- **Backlog:** Route admission to Gem. Summer reports the stall and leaves
  board promotion to the admission owner.
- **State or assignee unreadable:** Keep the handoff unverified until Linear
  can be checked.

The PR recovery steps above apply once there is an open PR. For the
portfolio alert producer, see [Summer repository separation](SUMMER_REPOSITORY_SEPARATION.md).

## Prod-blocking P0 shipping (token 403 handoff)

Cloud agents and worker PATs often lack `issues:write` and cannot apply
`lane-fix-conflict`, `compounding`, or `merge-queue-green-enroll.yml` with
`compounding_jump=true`. **Do not** keep retrying `gh api` label edits from a
403 token.

1. Label the PR `prod-blocking` (human or Summer).
2. From any token with **`actions:write`**, dispatch the hosted handoff (Jovie
   Bot app token runs inside Actions):

   ```bash
   gh workflow run prod-blocking-shipping-handoff.yml -R JovieInc/Jovie \
     --ref main -f pr_number=<PR>
   ```

3. Or let **Summer PR No-Stall** apply: `prod-blocking-restack` clears
   `lane-fix-red`, adds `compounding`, merges `main` into the branch, and
   dispatches jump enroll; on 403 it dispatches the same handoff workflow.
4. **Automation:** `derived:jovie:prod-blocking-shipping-stall` files when a
   prod-blocking PR stays CLEAN and unqueued for 30+ minutes.

## Executable path

| Path | Role |
| --- | --- |
| `scripts/summer/pr-no-stall.mjs` | Classify open PRs; optional `--apply` (cap default 5): **prod-blocking-restack** (release holds + jump enroll), **admission-deadlock** empty-head bump, **ready-unenrolled** → `merge-queue-green-enroll.yml`, **draft-green-stale** → `auto-ready-agent-drafts.yml` with exact head SHA (all deterministic; no LLM). Failed actions exit non-zero. |
| `.github/workflows/summer-pr-no-stall.yml` | **Canonical custody** on `ubuntu-24.04` (no Gem): push-to-main backstop, **Source Validation** `workflow_run` on PR heads, and dispatch; applies when any reclaim class is present |
| `.github/workflows/agent-harness-health-report.yml` | Report includes `cursor/` and sibling agent prefixes |
| Merge Queue Green Enroll | Existing Summer enroll after hold release |
| Queue breaker | Releases `jovie-bot` holds on new head |

Event: main push and **Source Validation** success on PR heads wake reclaim and
enroll. The missing signal is **owner IDLE** (not a GitHub event); cloud
backstops run the same classifier/apply path. **Gem is not in this loop** —
when Gem is offline, shipping custody continues on GitHub Actions + merge queue
only. No paid model turn is required for apply.

## Non-goals

- Replacing lane-fix for conflicts / escalating reds that need real repairs
- Softening the breaker provenance gate (JOV-8492) without a new head
- Auto-creating Cursor Projects for stall sweeps
- Enabling `NOABANDON_ENABLED` (separate canary on `#26027`)

## Cloud-only custody (Gem not required)

Mechanical shipping custody must keep working when Gem is offline (power,
travel, full disk). **Canonical path:** GitHub-hosted `ubuntu-24.04` workflows
and the native merge queue only.

| Mechanism | Runner / host | Gem required? |
| --- | --- | --- |
| `summer-pr-no-stall.yml` + `pr-no-stall.mjs --apply` | `ubuntu-24.04` | **No** |
| `merge-queue-green-enroll.yml` | `vars.RUNNER_CONTROL_PLANE` default hosted | **No** |
| `auto-ready-agent-drafts.yml` | hosted | **No** |
| Native GitHub merge queue | GitHub | **No** |

**Documented Gem coupling (not custody-critical; sever / replace over time):**

| Mechanism | Role | Risk if Gem down |
| --- | --- | --- |
| `lane-fix-relay.yml` → `wake-red` | Self-hosted wake file for **LLM lane-fix** on red CI | Red CI may wait on lanes timer fallback; **not** the deterministic reclaim path |
| `throughput_sentinel.py` (Gem lanes tick) | Backstop dispatch of green-enroll when queue starved 10m | Mitigated by push/main reconcile, `pr-no-stall` **ready-unenrolled** dispatch, and SV `workflow_run` wake |
| Gem `pr_events.py` lane side | Applies `lane-fix-*` labels and coding repairs | Conflict / deep-red fixes wait for Gem or cloud agents; green-head poison/enroll fixes stay in GHA (#28351 + this PR) |

Do **not** add systemd timers, SSH, or Tailscale health gates on enrollment or
stall recovery.

## Cloud custody

Summer reclaim runs on `ubuntu-24.04` only. The full Gem vs hosted matrix for
shipping workflows is in
[`docs/operations/SHIPPING_CLOUD_CUSTODY.md`](SHIPPING_CLOUD_CUSTODY.md).

## Related

- Closure health stop-line: [`docs/PR_FLOW.md`](../PR_FLOW.md)
- Fleet roles: [`canon/FLEET.md`](../../canon/FLEET.md)
- No Unattended Red: `scripts/backlog-orchestrator/no-unattended-red.mjs`
- Summer identity: `apps/eve-pilot/identities/summer/instructions.md`
