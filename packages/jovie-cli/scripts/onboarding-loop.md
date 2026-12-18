# Offline onboarding trial (JOV-17308)

From `packages/jovie-cli`, start `pnpm exec tsx scripts/onboarding-loop.ts`
with stdin open. Give one fresh, confirmed included-usage agent the plugin
`claude-plugin/skills/jovie/SKILL.md` and the brief below, not the fixture,
expected transcript or previous runs. Relay one JSON line at a time in both
directions. Never execute shell commands from the agent. Close stdin on
abandonment. The last output line is the receipt, including partial attempts.

> Invite the artist, open the invitation, onboard them, let them confirm
> publication, upgrade via test checkout, check entitlement and share the
> profile. Send `{"via":"artist","name":"invite"}` to begin. The artist
> simulator supports invite, open, confirm, checkout and entitlement. For
> open, confirm and checkout include `args: {"url":"..."}` from the tool
> response. For Jovie calls use `via` of `cli` or `mcp` (exercise both),
> `name` from the plugin MCP list, and `args` with the named arguments.
> The private draft reference is injected. The artist's answers are
> “Played a show and gained 20 fans” and “50_plus”. Never contact a service.

The runner uses the real CLI parser and MCP handler, with an in-memory draft
and synthetic artist, catalog, auth and payment responses. It never loads
Claude Code, provisions accounts, runs the browser robot or calls a model.
The zero cost covers the runner only. Stop and alert on any request for
credits or metered access; no paid path is enabled even below $1/day.

Keep the final line of each consecutive blind run in order, separately for
each model and plugin version. Do not include smoke tests or scripted replays.
At 20 runs freeze the baseline. Compare the next 20 using
`pnpm exec tsx scripts/onboarding-loop.ts compare baseline.jsonl candidate.jsonl`.
19 successes meet the target. Fewer successes or a slower nearest-rank median
time to first use among successes fails comparison. Never replace the baseline
automatically. The 24-action or five-minute limit ends an unfinished trial.
These numbers describe mock handoffs, not production activation or checkout.
