---
paths: ["scripts/backlog-orchestrator/**", "scripts/lanes/**", "docs/PR_FLOW.md"]
---

# Linear: Issue Gating + Ownership Contract

How agents claim, transition, and finish Linear-tracked work without colliding with each other.

## Task routing and blocked handoffs

Jovie company work uses Linear for intake, ownership, delegation, status,
artifacts, blockers, and follow-up. Reconcile the existing issue before
creating or dispatching work. Keep one accountable owner and continue in
that issue's thread through the [fleet bus](../../canon/FLEET.md#fleet-bus).

Authentication, publishing, tool, or runtime failures do not change the
task's classification, tracker, or owner. Record the non-secret blocker,
prepared artifacts and exact source heads, remaining checks, and next
accountable action on the existing Linear issue. Continue independent
authorized work and use the existing company handoff path.

Do not create a Roma task, duplicate, or execution relay for company work
unless Tim explicitly requests that route for this work. Tool availability
and a blocked company execution path are not routing authorization.

Personal and mixed requests remain private under
[PRIVATE_WORKFLOWS.md](../../scripts/backlog-orchestrator/PRIVATE_WORKFLOWS.md).
Only an authorized company-only implementation slice enters Linear; private
financial facts, credentials, and raw conversation context stay private.

## Linear team creation

Use the existing JOV, LYB, and SYM teams. For new product or repository
categories, use `product:*` or `repo:*` labels on JOV. Keep existing issues on
their teams.

Before creating a team for a durable group of people, document its distinct
workflow, cadence, or privacy need in a Linear issue. From the
[shared registry checkout](https://github.com/JovieInc/ci/blob/main/guards/resources.mjs),
run `node guards/resources.mjs can-create --kind linear-team` with `--name`,
`--people-group-need` (`workflow`, `cadence`, or `privacy`), `--reason-issue`,
and `--enroll-drift-guardrail` with the issue tracking enrollment. Stop if the
check refuses the request or is unavailable. Confirm the team is enrolled in the
[drift guardrail](https://linear.app/jovie/issue/JOV-13101) before writing to it.

## Issue Gating

<!-- EVENT 2026-10-29: agent-ready retired -->
Triage defect (JOV-17145): a Todo or Backlog issue that says it waits in prose (`starts after`,
`wait until`, `starts when`, `once … merges`) without a matching Linear **blockedBy** relation must be
split or related before it is treated as healthy intake. See [issue-filing-slices](../../docs/agents/issue-filing-slices.md).

`agent-ready` is retired as an admission requirement, like `tim-hold` before it. Backlog admission
computes readiness from what matters: a spec of at least 200 characters with acceptance criteria (or a
Done section), no machine hold label or hold text, no open **blockedBy** blocker, no red-line or sensitive text. A missing
spec is drafted by Summer (Proposed spec section). Summer's rank, priority, the per-tick admission cap and
WIP limits are unchanged. The label is still accepted and some intake still writes it; nothing may require
it. Do not add it by hand to make an issue admissible, and do not write new code that reads it as a gate.

<!-- JOV-INV-028 -->
Legacy `human-review-required`, `needs-human`, `no-auto`, `tim-hold`, `tim:hold`,
`hold:tim` and `do-not-merge` labels are invalid automation holds (EVENT
2026-10-28: nothing waits on a human; reserved decisions are one non-blocking
Ovie card with a default and a deadline). Remove them when encountered and continue through the normal
machine gates. Product taste is steered before PR creation or certified after
landing behind a feature flag — except launch/core surfaces, which ship live or
stay a draft (canon/OPERATING_SYSTEM.md §1.16). A physical or external action
ships disabled and is tracked as a separate post-landing authority action; it
never parks the code or issue.

## Durable Follow-Up Capture

Linear is the durable destination for every actionable follow-up an agent chooses not to implement, including optional or candidate work. Before closing out the current work, any final answer, PR body, plan, review, handoff, or status update that says "did not do X", "consider later", "follow-up PR", "deferred", "future work", "not in scope", or similar must include a created Linear issue ID.

Do not leave follow-up work only in inline `// TODO` comments, `TODOS.md`, PR-body bullets, chat memory, review summaries, or "remaining risks" prose. If it is worth mentioning as future work, it is worth tracking in Linear.

Create follow-up issues on the relevant team, usually `Jovie`. Do not add the `automated` label by default, so optional work stays visible without being blindly dispatched by automation.

### Required follow-up issue shape

Use this structure for every follow-up issue:

```markdown
## Source
- Current issue: <JOV-XXXX or "ad-hoc">
- Source PR: <PR URL or "not opened yet">
- Source branch/session: <branch name or session context>

## Follow-up
<What was not done. Be specific enough that another agent can find the code or workflow.>

## Why it matters
<User impact, risk reduction, cleanup value, or product reason.>

## Classification
Required / Candidate

## Acceptance criteria or triage question
<Required work gets acceptance criteria. Candidate work gets the decision question.>

## Dependency
<Use blockedBy or note that this depends on the source issue/PR landing first. Otherwise "None".>
```

For optional work, title the issue `Candidate follow-up: <title>` and include this exact note in the description:

> Pickup agent must first judge whether to implement, close, or split this.

If the follow-up depends on the current work landing first, use `blockedBy` to link it to the current issue when possible. If no direct relationship can be created, include the dependency in the issue description and reference the follow-up issue ID in the current PR description and any planning/design docs.

This applies equally to scope deferred to ship faster, scope noticed but intentionally skipped, pre-existing failures discovered during verification, test gaps, design debt, optional polish, and future product work.

## Linear Ownership Contract

Every agent working a Linear-tracked task MUST follow this three-state contract.

Multiple agents run in parallel (Conductor workspaces, autopilot, ad-hoc sessions). Linear state is the shared signal other agents use to see what is in flight — if you do not mark your issue In Progress, you invite collisions where two agents edit the same files.

### The contract

1. **On start — require an `In Progress` Linear receipt.** Linear-backed Symphony records the transition as part of an admitted lease. Ad-hoc agents must do it manually before edits. If the issue is unassigned, assign it to yourself (or the human owner) at the same time.

2. **On PR open —** behavior depends on how the work was started:
   - **Symphony-dispatched work:** follow the lease handoff and require its `In Review` transition receipt.
   - **Ad-hoc work** (direct agent sessions, manually opened PRs): manually transition the Linear issue to `In Review` when you open the PR.

   In both cases, preserve the PR body's `<!-- linear-issue-id:... -->` comment and the `jov-XXXX` branch pattern so `linear-sync-on-merge.yml` can find the issue at merge time.

3. **On merge — no action required for a normal implementation issue.** Merge is not Done (JOV-7694). `linear-sync-on-merge.yml` moves the issue to `Merging` until a verified production generation (served `jov.ie/api/version` build with a Production Verified marker) contains the merge, then to `Validating` while any required receipt in its `validation-manifest:v1` is missing, `Rework` when a required receipt fails, and `Done` only when every required receipt passes. A normal implementation issue needs only the deployment receipt. Commissioning, goal, and parent issues; issues reopened after an earlier Done; unchecked acceptance boxes; commissioning-proof sections; runtime-check issues; and secrets/infra issues or issues with an explicit human-only step — where a merged pull request cannot swap a secret or rotate a credential and a deploy cannot prove the exposure closed (JOV-9959), so a partial guard PR must not auto-close it — also need an `outcome` receipt. Risk rules that block unattended release, unknown risk, or `validation-required: human-certification` need a `human-certification` receipt. A change that invalidates a UI row in the [assurance matrix](../../scripts/invariants/assurance-matrix.json) (`uiEvidenceRequirements`, JOV-7713) owes evidence keyed on the row's `ui.judgment`: machines review correctness, the founder reviews taste. `deterministic` and `mixed` rows need a `screen-audit` receipt (the JOV-7713 screen-audit ledger showing every changed screen green on the exact production build); `taste` and `mixed` rows, or `validation-required: founder-taste`, need a `founder-taste` receipt. For those, the lifecycle files one founder `jovie.work-order/v1` (JOV-7703) per binding merge in the issue body; Summer cards it in Ovie (JOV-7739) and posts the `jovie.work-result/v1` decision, which the lifecycle reads as the receipt. A rejection routes to `Rework` with the founder's note. An `escaped-defect` issue needs the [product + detector closure receipt](../../docs/quality/ESCAPED_DEFECT_CLOSURE.md), with live JOV-2967/JOV-7084 detector output, on a verified production generation. Record an owner receipt with `node scripts/lib/linear-sync-on-merge.mjs receipt --issue <JOV-ID> --kind outcome|human-certification|screen-audit|founder-taste --status pass|fail --sha <verified production sha> --evidence <url> [--note <text>]`. Open linked PRs, open sub-issues, or a red remediation check hold the issue in place with a comment.

Do not duplicate a Symphony-owned transition. Do not manually mark an issue `Done` on merge; record the missing receipt instead, and the lifecycle moves it. Do not expect a child merge to complete a commissioning parent.

### Entry proof and remaining validation

`Validating` means the applicable release is known and its entry checks have
passed; required customer/runtime acceptance may still be pending. It does not
mean final acceptance already happened. The Jovie web writer requires a served,
Production Verified generation containing the binding merge before entry. Native
publication, channel availability, installation and running identity remain
separate receipts under the native release contracts; web deployment cannot
attest those stages.

The manifest is the bounded list of remaining obligations, not permission to
repeat every company check. Explicit `validation-required: screen-audit` is
required even when no UI matrix row was inferred. Unknown proof holds completion;
a required failure routes to `Rework`; fresh passing receipts trigger the existing
webhook/deployment reconciliation path to `Done`.

A commissioning parent with no implementing PR may bind its own `outcome`
receipt to the exact production build it exercised. The lifecycle still checks
verified deployment, all linked work, and every other required receipt. Child
delivery timestamps must be complete and the parent's outcome comment must be
newer than the last child completion/cancellation; an earlier outcome cannot
certify work delivered later. Each reopened episode gets a new parent evidence
request even when the terminal children are unchanged. Child
completion only requests this validation; lane reconciliation never writes the
parent's `Done`. Ordinary implementation issues still require their merged PR.

After reopening from `Done`, receipts belong to a new acceptance episode.
The lifecycle reads complete paginated Linear history and uses the latest server
reopen timestamp. Older receipts and timestamp-free description closure markers
cannot close the new episode. Re-record the new outcome/closure proof in a comment
after that transition. An unreadable episode boundary holds the state with an
actionable history-read explanation. Founder taste orders also bind to this
episode, so a delayed prior decision cannot satisfy or strand the new request.

### Literal observation metadata in issue descriptions

Keep the existing `sentry-observation:v1` HTML comment and its JSON inside a
fenced `text` code block when registering an observation in an issue description.
Linear normalizes bare description Markdown, including bracket escaping and
issue links, which can corrupt the stored JSON even when the write succeeds.
The fence preserves the existing schema; do not relax or unescape the parser.

After writing, read the raw server description and run the maintained
`inspectObservationIssue` against complete current comments/history. Verify the
exact plan, binding, episode, incident denominator and full window before calling
it enrolled. A trimmed newline outside the fence is formatting, not a changed
plan. Enrollment schedules the existing producer; it does not prove coverage or
permit a passing receipt before every required observation is satisfied.

### Symphony-dispatched work

When Linear-backed Symphony dispatches work, it must hold the Linear lease and record the `In Progress` transition before implementation begins. If your session was started by Symphony, verify that receipt and do not create or consult a GitHub Issue as fallback intake.

### How to transition

With Linear MCP available (most Claude Code sessions):

```
# 1. Get the team's state IDs
mcp__claude_ai_Linear__list_issue_statuses({ team: "<team-id-or-key>" })

# 2. Set the issue to In Progress
mcp__claude_ai_Linear__save_issue({ id: "<issue-id>", state: "<in-progress-state-id>" })
```

Without Linear MCP, use the existing Linear GraphQL client pattern: look up the state where `name` matches `/in progress/i`, then call `issueUpdate`. Fail closed on authentication, rate-limit, or mutation errors; never fall back to GitHub Issues.

### No Linear issue (ad-hoc work)

If the user asks you to fix something without a Linear issue, either:

1. Create a Linear issue for it and move it to In Progress, OR
2. Explicitly state "no Linear issue — ad-hoc" in your first status message so the human knows coordination is manual and other agents won't see this work.
