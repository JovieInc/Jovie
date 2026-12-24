# Golden-path walk recorder

Records a production golden-path walk as a canary and writes the
`scripts/dogfood-judge` run contract, so the vision judge and the buyer-eval
gate read the same recording.

```sh
CRON_SECRET=… DATABASE_URL=… BETTER_AUTH_SECRET=… OUT=… node scripts/golden-path-walk/walk.mjs # new visitor: homepage -> /start chat -> artist and handle -> email OTP -> live profile
FLOW=./flow-returning.mjs EMAIL=browse-ready+clerk_test@jov.ie node scripts/golden-path-walk/walk.mjs # sign-in -> app -> profile -> chat -> billing -> pricing
FLOW=./flow-latency.mjs EMAIL=browse-ready+clerk_test@jov.ie node scripts/golden-path-walk/walk.mjs # 6 chat turns: ms to first visible answer -> latency.json
FLOW=./flow-teleprompter.mjs EMAIL=browse-ready+clerk_test@jov.ie node scripts/golden-path-walk/walk.mjs # sign-in -> studio -> 3s fake-camera take -> saved, plays, in Library -> smoke takes deleted, even after a failure
curl -H "authorization: Bearer $CRON_SECRET" https://jov.ie/api/internal/teleprompter-takes/usage # studio take totals only, without the canary's
node scripts/golden-path-walk/latency-gate.mjs <OUT>/latency.json ~/.local/state/jovie-golden-path-cert/chat-latency-history.jsonl # p95 <= 2s; report-only until 3 passes
node scripts/dogfood-judge/cli.mjs judge --surface claim-signup-to-live-profile --run <OUT>
```

Run the judge example from the judge host. The walk uses canary identities
only and releases shared-pool artist bindings for that run's email.

| Certification stage | Evidence |
| --- | --- |
| Homepage | `homepage` records the entry and the hero's Claim your profile link. |
| Claim | `claim chat` records `/start`. `signup otp step` and `signed in and onboarding claimed` record the email-code handoff. A waitlist visit or receipt fails the run. |
| Artist | `artist catalog preview` records the selected artist and a populated catalog. The claim must keep the handle selected in `handle confirmed`. |
| Profile-live | `profile live` verifies the claimed handle, artist heading, and a release link on the public profile. `receiptMs` measures from the email-code request to first value. Release smartlink navigation and AI response checks also run in `prod-cert-start-chat.spec.ts` and `smoke-prod-auth.spec.ts`. |
| Checkout | `apps/web/tests/e2e/canary-claim-checkout.spec.ts` covers checkout and entitlement with Stripe test mode. |

A fresh claim that still needs operator proof fails the walk. The live-profile
step also requires the canary to be eligible for direct public URL visibility
under the test-profile policy.

### Does a new artist get in? (`signup-admission-prod-walk.yml`)

`run-signup-admission.mjs` leases a test account, runs
`flow-signup-admission.mjs` once on production and releases the lease. It
passes when the claim succeeds without a waitlist, keeps the chosen handle and
leaves the profile private until ownership is confirmed. It never approves or
publishes the account.

The workflow runs by hand, on `main`, one at a time. The repository is public,
so the log holds only step names and one result: admitted, waitlisted,
undecided or failed. Video, screenshots, the address and the claim response
stay in a private folder that is deleted at the end. Read the reason from
production with a read-only query, before the cleanup job removes the account:

```sql
SELECT e.status, a.reason, a.metadata->>'goldenPathHold' AS hold
FROM test_account_leases l
JOIN waitlist_entries e ON e.email_normalized = l.email
JOIN waitlist_audit_logs a ON a.waitlist_entry_id = e.id
WHERE l.owner = 'signup-admission' AND l.run_id = 'signup-<GitHub run id>'
ORDER BY a.created_at;
SELECT auto_accepted_today, auto_accept_daily_limit FROM waitlist_settings;
```

An admitted run files one card in the Ovie inbox titled "Verify artist claim:
<artist>". Reject it by hand soon after the run, before the cleanup job removes
the test account. Never approve it: approving links the artist to the test
account and publishes the test page. Rejecting refunds nothing, because nothing
was paid.

What a real artist goes through that this run does not: the bot check on
`/start` runs in Cloudflare's test mode, sign-in codes have a higher request
limit, the code is read from the database instead of an inbox, the cookie
banner is already answered, and the run stops before checkout and before
ownership is confirmed.

### Does a sign-in email arrive? (`inbox-delivery-proof.yml`)

`run-inbox-delivery.mjs` leases one of two addresses on the canary inbox
(`workers/canary-otp`), signs up once with the code that arrived there, checks
that the account was created after the code was requested, and releases the
lease. After a failed run it keeps the lease until it expires within an hour,
because a late sign-up on a closed lease would never be cleaned up. It has no
database access and never retries.

It runs on the 12-hour certification clock event, apart from release
certification. A pass means only that an emailed code signed up a new account.
It is not proof of admission, Google sign-in or a release. A run is `blocked`,
not passed, when a setting is missing or neither address is clean.

### Dedicated launch walk: disabled

Do not use this recorder or its shared artist pool for the dedicated launch
fixture. The claim-invite sender is closed, and this recorder's teardown
cannot withdraw a public profile after the recorder dies. A local lock or
`finally` block is not independent cleanup. Launch selectors stop before the
browser, database or artifact writer starts; there is no live override.

Before enabling a dedicated walk, require legitimate delivery to the fixed
recipient, exact target and session-owner checks before writes, and an
independent withdrawal that survives runner loss and verifies the retained
fixture is private. Signing in to an operator-prepared account does not certify
fresh signup. No launch evidence is emitted by this refusal.

The registered launch handle stays outside ordinary assignment and discovery.
During this private-only phase, the public document, profile read model,
creator JSON, feed and share image also refuse it even if a row is accidentally
marked public. Removing this protection requires an independently enforced
publication deadline and a crash-tested withdrawal path. The provisioner
and recorder cannot grant public access.

### Operator: prepare the private row only

`pnpm --silent --filter @jovie/web launch-fixture:provision --app-user-id <id> --provider-id <id>`
plans one private, unclaimed synthetic profile. Supply both IDs from independent
operator records. The fixed mailbox must already belong to the same verified
Better Auth and free, non-admin internal app account, with a current approved
waitlist entry and an admin approval record. The command cannot create that
account, approve it, issue an invitation, or grant proof.

Use only the private connection file, unexpired admission file, expected branch
name/ID, candidate SHA, protected DB comparison references and `DATABASE_URL`
from the existing **ephemeral claim-dogfood database** operator lane
(`.github/workflows/claim-checkout-dogfood.yml`). Run at the admitted checkout
SHA. No app host, Stripe, auth bypass or outbound keys are required. The
transaction also checks its database name and server-reported `neon.branch_id`;
if the endpoint does not expose that, stop. Never substitute staging or
production, create a branch for this script, or manufacture admission artifacts.

Only after a successful plan, an authorized operator may append `--apply`.
It inserts one row, with no owner, token, proof, artist ID or public visibility.
It never edits an existing row, creates related rows, sends mail or starts a
walk. Repeat application and collisions refuse rather than adopting or
resetting anything. The isolated branch's existing expiry/disposition owns
retention. This command does not authorize publishing the fixture.

## Agents through the /start bot check

Every production agent (cert, demo, QA, walks) uses
`scripts/synthetic-passage-mint.mjs`: `installPassageRoute(page, …)` for
Playwright, or the CLI under `doppler run --project jovie-web --config prd`
for a single token. Never rely on the fail-open path: `/start` admits a
failed Turnstile check on an unverified budget (4 fresh chats per IP per
hour, 120 globally) that exists for real people whose browsers cannot run
the widget.
