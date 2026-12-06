# Official Symphony team-scope compatibility

Jovie's `WORKFLOW.md` uses a JOV team key and rejects `no-symphony`;
stock `openai/symphony` v0.0.3 must not be started with this workflow
because it only supports project scope.

Use the reviewed `JovieInc/symphony-ops` adapter at these immutable identities:

- integration source `fae11882085d83d8d2a58f0f864a9eb1b6e40db8`
- upstream source `1c0fb6c8e8ef9031a2c861e62af5f9e66cee39cb` (`v0.0.3`)
- overlay SHA-256 `aa7159e51fe41d3c712e3870ba82a314e93eb384e8189c649dd0f69aec1ef989`

Before installation, the runtime owner must verify the platform artifact, source
tuple, current workflow, process identity, existing claims, and known-good
rollback. An identity mismatch or malformed scope holds new dispatch; it never
authorizes a project/label fallback or duplicate poller.

Supply `LINEAR_API_KEY` through the host secret manager. Source review and merge
remain independent of adapter promotion; only the existing runtime owner may
install, restart, canary, roll back, or certify activation.

## Verify recovery from a portfolio dispatch stall

For an `improvement-portfolio-slo` alert, open the delegated issue in Linear
and check its current state, assignee, and state history. If it is still in
Backlog without an owner, route it through Gem admission or an authorized
coordinator for direct pickup. Summer can report the stall. Gem admission
or the coordinator owns the state transition.

If the delegated issue has an owner and has reached In Progress or a later
delivery state, leave it with its current owner and record the current Linear
state and any linked PR on the alert. Use the Linear state history and the
alert's delegation timestamp to assess the 15-minute pickup SLO separately.

For [JOV-14472](https://linear.app/jovie/issue/JOV-14472), the alert identified
an unowned Backlog item. Linear recorded the move to In Progress on Nov 28
at 22:37 UTC, more than six days after the Nov 22 delegation and beyond the
15-minute SLO. The Dec 5 recheck found
[JOV-14446](https://linear.app/jovie/issue/JOV-14446) assigned to Tim White and
In Review with [PR #27085](https://github.com/JovieInc/Jovie/pull/27085).
Track delivery on JOV-14446.
