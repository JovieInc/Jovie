# Agent identity and skills delivery plan

[JOV-17071](https://linear.app/jovie/issue/JOV-17071) tracks whether an agent
can take authorized revenue-path work and leave evidence that the same agent
completed it. The first slice maps the path and checks the Ops-to-Jovie identity
projection. Measure the share of sampled, authorized work receipts that join
back to the expected identity, skill revision and issue. A missing join is a
failure. The PR for this slice supplies a delivery receipt for the scoped check.

## Identity → skill → authorized work → receipt

| Hop | Authority and evidence |
| --- | --- |
| Resolve identity | The [Ops identity registry](https://github.com/JovieInc/Ops/blob/main/jovie-private/canon/agent-identities.json) owns the identity ID, status, owner and principal bindings. [Jovie's redacted projection](../../canon/agent-identities.json) supports local validators. Runtime worker IDs, CI resource names and mesh sender kinds are joins to the Ops identity. |
| Resolve skill | [The resolver](../../.claude/skills/RESOLVER.md) routes by intent. The selected leaf `SKILL.md` at the repository revision owns the instructions. gstack leaves are generated from their vendored templates, and [skills-lock.json](../../skills-lock.json) pins external skills. Capture the selected path and revision in the execution evidence. |
| Authorize work | Linear owns the issue and acceptance criteria. The admission or lease receipt binds the approved scope to the worker. For product fleet calls, [the action contract](../../packages/action-contracts/actions/fleet.ts) defines founder-attested identity, command scope and the mission's founder intent reference. Self-reported availability and capability are operational metadata. The current product fleet mission commands are limited to anonymous product reads. Ordinary engineering changes use the separate [PR delivery flow](../PR_FLOW.md). |
| Attribute result | A product fleet `work.report` terminal receipt carries the worker, mission, lease, timestamp, outcome and evidence references. Join the mission to the Linear issue and the worker to its provisioned identity. For an engineering issue, join admission identity and issue to the work-key-marked PR, its exact head and the delivery receipts. For either lane, preserve the skill revision in linked evidence. |

For a golden-path assignment, an agent delivering a checkout fix uses the
engineering path. An agent exercising a permitted product read can use a fleet
mission. Both need attributable evidence for the authorized scope.

## Correctness checks

| Signal | Green evidence | Deliberate red cases |
| --- | --- | --- |
| Weekly skill eval | A fresh executed main-branch receipt from [Skill evals (live)](../../.github/workflows/skill-evals-live.yml) with a nonzero paired case count, complete passing results for the expected cases and the model label. Measure age from execution. | Missing receipt, age beyond the seven-day cadence, skipped receipt as the sole evidence, zero cases, incomplete results or failed verdict. A not-due invocation only preserves health while a previous passing receipt remains fresh. |
| Unattended agent liveness | For each agent expected to receive work unattended, require a recent receipt from its configured native scheduled routine or event callback, tied to the expected identity and delivery ID, within that routine's documented cadence or callback deadline. | Missing callback or schedule, skipped invocation, stale receipt, identity mismatch or failed acknowledgement. App uptime, worker availability and a manual ping cannot supply this evidence. |
| Identity parity | Match the public identity fields of the Ops source and Jovie projection using the read-only command below. The existing `pnpm ownership:live` also reports live mesh roster discrepancies. | Source unreadable, either registry invalid or empty, missing or extra IDs, or a public field mismatch. A matching static projection cannot establish runtime liveness. |

The skill-eval workflow listed two failed manual runs on November 29. In the
December 8, 2026 [scheduled parent run][freshness-run], the reusable eval job
reported success while both evaluation and artifact upload were skipped. Five
of the six latest Node Runtime Freshness runs failed in the same snapshot. The
current workflow source uses the last executed receipt to decide when to run.
Require a fresh scheduled receipt to verify rollout. Track skipped and empty
eval health under
[JOV-17024](https://linear.app/jovie/issue/JOV-17024) and cadence under
[JOV-17023](https://linear.app/jovie/issue/JOV-17023).

[freshness-run]: https://github.com/JovieInc/Jovie/actions/runs/47990751636

Run the projection check from Jovie with access to a current Ops checkout:

```sh
node scripts/agent-identity-parity.mjs "$JOVIE_PRIVATE_DIR/canon/agent-identities.json"
```

The checker reports identity IDs and differing field names. Run it when reviewing
an identity change or regenerating the redacted projection. Resolve drift against
Ops before publishing the projection. On December 8, the accessible Ops and
Jovie copies agreed on these fields across 36 identities. The box and local mesh
rosters were unavailable in the task environment.

## Dependencies and single points of failure

```mermaid
flowchart LR
  Ops["Ops identity registry"] --> Jovie["Jovie redacted projection"]
  Ops -. intended binding .-> Worker["Fleet worker registration and scopes"]
  CI["CI resource catalog"] --> Admission["Linear issue and admission"]
  Jovie --> Admission
  Admission --> Lease["Authorized work or fleet lease"]
  Worker --> Lease
  Skills["Resolver and pinned skill leaf"] --> Lease
  Lease --> Receipt["Attributed terminal or PR delivery receipt"]
  Box["Box roster and local mesh registry"] --> Summer["Summer legacy inbox"]
  Box --> Hub["Frozen Cloudflare mesh hub"]
  Ops -. intended identity join .-> Linear["Linear fleet bus"]
  Summer -. migrate .-> Linear
  Hub -. migrate .-> Linear
  Linear --> Lease
  Schedule["Node Runtime Freshness clock"] --> Eval["Skill eval relay and receipts"]
```

| Rank | Dependency | Failure and containment |
| --- | --- | --- |
| 1 | Ops identity authority and principal bindings | Conflicting or stale projections can route a packet to the wrong agent, duplicate work or keep a retired agent routable. Compare projections before publishing and fail closed on an unresolved identity binding. |
| 2 | Message transports and native wakeups | Three transports can disagree about delivery. A silent scheduled routine, missing event callback, or Linear outage can strand work. Keep the work key stable through retries and require an unattended acknowledgement before shifting each recipient. |
| 3 | Hub admin and credential ownership | The issue reports a legacy admin write path without Tim approval, shared copies of mesh tokens without a rotation cadence, and retired Hermes credential references. Keep material private and route any change to provisioning, credential rotation or revocation through Tim. Hermes cleanup is tracked in [JOV-8675](https://linear.app/jovie/issue/JOV-8675). |
| 4 | Freshness clock and eval relay | A broken reusable-workflow call, missing relay authorization or stale artifact can make skill readiness look healthy without execution. Track executed receipt age and verdict separately, and qualify the scheduled path with both a passing run and deliberate red inputs. |

## Convergence

1. Keep Ops as the sole writer of identity and lifecycle status. Derive Jovie's
   redacted view and the identity bindings consumed by CI and host rosters from
   Ops. Keep CI resource descriptions and the product fleet schemas in their
   current owning repositories. Reconcile aliases and lifecycle states before
   routing, including Lola's unregistered state and HyperAgent's disabled state.
2. Under [JOV-12296](https://linear.app/jovie/issue/JOV-12296), migrate recipients
   to the Linear fleet bus in batches. Observe delivery before cutover. Require
   a native unattended acknowledgement and one attributable receipt per work key
   through duplicate delivery and retry. Direct each batch through a single
   dispatch path. If either receipt is missing, restore the previous route and
   reconcile in-flight work keys before retrying.
3. After all recipients meet those checks, retire the legacy inbox and frozen
   hub as routing authorities. Any admin access, credential retirement or rotation
   needs Tim's review. Keep historical receipts available to reconcile work sent
   before cutover.

Ship now with read-only identity parity and the documented evidence contract.
Re-evaluate when the scheduled eval and native callback paths produce both
passing and deliberate-red receipts. Then make readiness use those receipts and
advance the recipient-by-recipient cutover. The live rollout and roster joins
remain tracked by JOV-17071 and the linked issues above.
