# Portable agent policy pilot

`jovie-agent-policy/` is an [Agent Plugins 1.1](https://github.com/agentplugins/agent-plugins-spec/blob/main/spec/1.1.0.md)
package with one portable `PreToolUse` hook. It holds company-wide tool-call
rules that make sense in any repository. It ships in **shadow mode**, and no client config
in this repository loads it.

## Contract

- The handler denies or stays silent. It has no code path that returns `allow`, so it can
  never satisfy a permission prompt or override another control.
- It decides only from the portable `tool_profile` (`shell`, `file.modify`,
  `file.read`). Native tool names and inputs are ignored. Calls without a
  profile, MCP calls, web fetch/search and unknown profiles get no opinion.
- Only an exact `--mode enforce` can change client behaviour. In shadow mode
  (also the result of a missing or invalid mode), every outcome exits 0 with
  no output. That includes malformed input, a bad policy and the stdin
  deadline. A client configured to fail closed therefore cannot block on it.
- In enforce mode, an internal error exits 1 with no output. That is a portable
  handler failure, and the client's failure policy decides: most fail open,
  while Grok `failClosed` and Factory `onFailure: "block"` deny.
- Reading stdin has a deadline (default 2 s, `--deadline-ms`) and a 1 MiB cap.
  The handler stops on its own before a typical client timeout.
- It cannot guard against failures outside itself: `node` missing from PATH
  or a client timeout shorter than the deadline. Either one is a launch or
  timeout failure, and a fail-closed client then blocks even in shadow mode.
- Telemetry (`$PLUGIN_DATA/pre-tool-use.jsonl`) and stderr carry only
  fixed codes: `at`, a 12-hex hashed session, `mode`, `outcome`, `profile`,
  `rule` and `error`. No command text, paths, cwd, tool names or tool input.
- Hooks are advisory guardrails, not a security boundary. An agent can route
  around a pattern (`bash -c`, scripts, other tools). Branch protection, the
  merge queue, required checks, secret scanning, Doppler access and Vercel
  permissions stay authoritative.

Repository-specific rules (Drizzle migration history, `middleware.ts`,
`biome-ignore`, marketing static pages, cron, prod DB session settings,
primary-checkout and profile boundaries) stay in `.claude/hooks/`. They are
not copied here.

## Client support (verified 2026-12-16)

| Client | Jovie config today | Portable `hooks.json` | Evidence |
| --- | --- | --- | --- |
| Claude Code | `.claude/settings.json` (13 native hooks) | No | Not a 1.1 launch client. Its plugins use their own `hooks/hooks.json` format. |
| Capy | Capy threads | No | Capy docs: accepts 1.1.0 manifests but ignores third-party `hooks.json`. Native TypeScript hooks only, via `extensions["ai.capy"].hooks`. |
| Codex | `.codex/hooks.json` (SessionStart, Stop) | Claimed, not verified here | Launch client per the Vercel changelog. openai/codex#39895: a root `plugin.json` disabled plugin hooks under 1.0. Project hooks need `/hooks` trust review. |
| GitHub Copilot | none | Claimed, not verified here | microsoft/vscode#338680: plugin hooks were not invoked in 1.139/1.140, and `PLUGIN_ROOT` is missing in the local harness. |
| Grok Build (formerly Cursor) | `.cursor/hooks.json`, `.grok/config.toml` | Claimed, not verified here | Grok docs: fail-open unless the hook sets `failClosed`. |
| Antigravity, Kiro | none | Claimed, not verified here | Launch clients per the Vercel changelog. Not used in this repository. |
| Factory Droid | none (`.factory/` absent) | No evidence | Factory documents its own `hooks.json` (matcher groups, `commandRegex`). It is not a 1.1 launch client. |
| Windsurf / Devin | `.windsurf/hooks.json` (post_write_code) | No evidence | Not a 1.1 launch client. |

"Claimed" means a vendor announcement with no local run. No client binary was
installed for this pilot. The agent-plugins.org compatible-clients page still
lists only skills and MCP for every client.

## Coverage

| Policy | Claude native | Portable pilot | Authoritative control |
| --- | --- | --- | --- |
| Push / force-push to main | yes | yes | Branch protection and merge queue |
| `--no-verify` | no | yes | Required CI checks rerun every gate |
| `gh pr merge --admin` | prompt only | yes | Branch protection admin enforcement (unverified) |
| Package publish | yes | yes | Registry credentials not issued to agents (unverified) |
| Production deploy | prompt only | yes | Vercel and Cloudflare permissions (unverified) |
| Destructive `rm`, raw device writes | yes | yes | Machine isolation |
| Secret env and SSH key read/modify | no | yes | Secret scanning, Doppler |
| Repository-specific rules above | yes | no (by design) | Migration Guard, proxy guard, lint, CI |
| Shell indirection (`bash -c`, scripts) | no | no | CI and server-side controls |

## Rollout

1. Merge in shadow mode. Nothing loads it yet.
2. Verify one launch client by hand: install the plugin locally for one
   operator and confirm `PreToolUse` fires with a `tool_profile` and that
   `PLUGIN_DATA` receives would-deny records. Codex first, since Jovie
   already runs Codex hooks.
3. Shadow for one week on that client. Review would-deny records for false
   positives, and keep handler time under 100 ms per call. Measured: about
   60 ms on a cloud machine.
4. Flip `--mode enforce` in a separate PR, one client at a time.
5. Add a Capy adapter that wraps the same policy in a native
   `extensions["ai.capy"].hooks` entry. Claude Code keeps its native hooks.

## Rollback

Remove the plugin from the client, or set `--mode shadow` in `hooks.json`.
Shadow mode cannot block anything. Reverting the PR removes the package. No
other control depends on it.

## Tests

```sh
node --test ops/agent-policy/portable-hooks.test.mjs ops/agent-policy/portable-hooks-failures.test.mjs
```

The test acts as a minimal Agent Plugins client. It covers deny, no opinion,
shadow logging, unintercepted and unknown profiles, handler failures, and
parity with `.claude/hooks/bash-safety-check.sh` on shared rules.
