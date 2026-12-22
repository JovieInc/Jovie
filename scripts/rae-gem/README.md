# Rae (Hermes) on Gem

Rae, Tim's Hermes assistant, runs on Gem as the single home of its Kanban board (JOV-17773). Gem is always on, so the Personal board keeps moving when Tim's Mac sleeps.

## What runs

| Piece | Command | Notes |
|---|---|---|
| Gateway and dispatcher | `rae-gem.sh loop gateway` | `hermes gateway run --external-supervisor --replace`. The dispatcher runs inside it, only for the `default` profile (`kanban.dispatch_profiles: default`). |
| Health watcher | `rae-gem.sh loop health` | `rae-kanban-health.mjs watch` under `doppler run --project jovie-web --config dev`, which provides `LINEAR_API_KEY`. |
| Hosted dead-man | Automation Liveness | Reads the heartbeat gist (`gem:rae-kanban-health` in `canon/automation-registry.jsonl`) and files an alert after 60 silent minutes. |

Gem's container has no systemd user session, cron or Docker socket. Each loop holds an `flock` and restarts its child with backoff from 5s to 5 minutes, so a second `start` does nothing and one board never gets two dispatchers. A host restart stops both loops. The hosted dead-man then fires and its owner runs `start`.

```bash
scripts/rae-gem/rae-gem.sh start    # idempotent
scripts/rae-gem/rae-gem.sh status   # one JSON line, including the last heartbeat
scripts/rae-gem/rae-gem.sh stop
```

## Health check

`rae-kanban-health.mjs check` runs `hermes kanban diagnostics` and lists blocked cards on every board. It files one `needs-tim` JOV issue for each stuck, stale or blocked card, and the Ovie inbox reads that label. When the card clears, the check closes the issue. Each issue carries only the board, the card id, the rule, the severity and the age. Card titles, bodies and error text stay on Gem, because personal work never enters Linear.

It also reports two problems on Gem itself:

- `dispatcher-disabled`: `kanban.dispatch_in_gateway` is false. This setting froze the board on the Mac from Dec 10.
- `env-unparseable`: Rae's `.env` has a line python-dotenv can't parse. The issue gives line numbers only, never values. A broken 1Password service-token line was this kind of problem.

`watch` runs the check on the dispatcher's own `blocked`, `gave_up`, `crashed`, `timed_out` and `reclaimed` events (and on `unblocked`, `completed` and `archived`, so a cleared card closes its issue promptly), and on dispatcher errors in the gateway log. It runs at most one check a minute. A 10-minute tick refreshes the heartbeat. The heartbeat's `at` field moves only on a healthy tick: the gateway is up, the dispatcher is enabled and the check finished. While the gateway is down, the health loop keeps running but the heartbeat looks silent, so the dead-man still fires.

## Secrets

Secret values are never copied from the Mac. Tim sets each value on Gem in `$HERMES_HOME/.env`, one `NAME=value` line each. The health check flags any line that fails to parse. Rae's model key stays the AI Gateway Token Pass key `rae-token-pass` (JOV-17474).

## Cutover from the Mac

1. On Gem, set Rae's secrets, then run `rae-gem.sh start`.
2. Verify on the `gem-verify` board. A card should be claimed, run and closed, and a deliberately blocked card should appear in the Ovie inbox and then clear.
3. Stop the Mac gateway. Only after that, export the Personal board there (`hermes kanban boards export personal`) and import it on Gem (`hermes kanban boards import`). This order means two dispatchers never claim from one board.
4. Turn on Rae's messaging platforms on Gem (`platforms.photon.enabled`) and re-add the MCP servers that need Tim's sign-in.
