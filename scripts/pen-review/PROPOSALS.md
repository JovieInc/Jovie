# Private proposal pages

The Pen host operator configures a **dedicated private Tailscale Serve HTTPS origin**
proxying to `127.0.0.1:8767` on the single-user Pen host. Never use Funnel, a
public proxy, or a shared host. Serve must replace client identity headers and
preserve Host. Set `origin` (HTTPS origin without a trailing slash) and `login`
(Tim's exact Tailscale login) in `~/.local/state/jovie-pen-review/private/review.json`
inside a mode-0700 directory. Refresh `scripts/hostops/install-pen-review.sh`
after the checkout contains this revision. Uninstall removes both jobs.

Share the `proposal` URL from a passing review result privately. Without the
host configuration only a relative path is emitted; no listener is installed.
Only certified PROPOSAL frames publish. Tim opens the link, selects a visible
element and adds a comment. A private `pin-event` file wakes the existing
sweep without a canvas edit or a timer. Refresh the same link for status and evidence.

The SQLite store retains the original PNG and element bounds, decisions and
receipt images. “Propose as a lasting rule” writes the exact statement to the
private `canon/design-rule-candidates.jsonl` under the same private directory.
This is an intake file, not permission to copy statements to public canon.
Keep receipts and state outside public checkouts. Pin quotes go to the existing
fixer and Workers AI review panel, not command arguments or timing events.

An unchanged area, unavailable verifier, failed panel or missing node is **not**
proof. Inspect the private receipt and re-review the frame after correcting the
problem. Never manually flip the status. Run `node --test scripts/pen-review/pins.test.mjs`
to replay the synthetic acceptance and refusal cases without live models.
