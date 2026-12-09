# Capy Particle-1 commissioning on the MacBook Pro

[Refs JOV-17059](https://linear.app/jovie/issue/JOV-17059). Chloe owns this handoff.
Confirm who owns the signed-in Mac session before sending any Capy requests.

## Pair the Mac and verify the account

Use Tim's existing Capy desktop session or `capy dock` on the MacBook Pro. Confirm
the MacBook Pro appears under Capy Settings → Devices and record its device ID.
Set included-usage exhaustion to **Ask me / ask before Capy credits**, turn off
automatic moves to cloud machines, and enable keep-awake while agents run.
Check whether Capy automations offer **This Mac** as a target. Record the result
without enabling an automation.

Create the API key in that session and store it directly in the macOS Keychain
as a generic password under service `capy-api`. Read it only from the Mac with
`security find-generic-password -s capy-api -w` and pass the output directly to
the API client. Keep the key out of terminal output, command arguments, logs,
and issue comments. If pairing or key storage requires a sign-in, 2FA, a new
account, a paid plan, or permissions the session lacks, stop and report
`[Chloe → Grok Bot] blocked: <step>` with the exact screen or error, what access
is needed, and the launchd job status.

## Prove a single repo-free turn

1. Capture the Capy Usage page and the spendable USD balance before the turn.
   Check the [model catalog](https://docs.capy.ai/api-reference/models/list-models)
   for `particle/particle-1` under the current key.
2. Use the [create-thread API](https://docs.capy.ai/api-reference/threads/create-thread)
   with a stable `requestId` and `device.deviceId` set to the recorded Mac ID.
   Set `device.workspace.kind` to `linked` and `device.workspace.root` to a
   dedicated empty local directory outside every checkout. Set
   `model.modelId` to `particle/particle-1`. Omit `projectId`, additional
   workspace roots, thread environment variables, and attachments. Use a harmless initial
   message such as “Reply with READY.” Wait for that turn to finish and record
   the thread ID and baseline usage for the next turn.
3. Send a second harmless prompt, such as “Reply with CAPY-PROBE-OK”, via
   [`POST /api/v1/threads/{threadId}/message`](https://docs.capy.ai/api-reference/messages/send-message).
   Send `delivery: queue`, the same explicit model ID, and a unique probe
   `clientKey`. Replay the identical send with the same key principal and
   thread. Require the same receipt `id` and `deduped: true` on replay.
4. Check the [thread status](https://docs.capy.ai/api-reference/threads/get-thread)
   and confirm that the admitted message reached a successful terminal result
   in the Mac thread. An admit receipt alone only confirms queuing.
5. Wait for usage to settle. Cross-check the Capy Usage page and
   [thread-filtered usage](https://docs.capy.ai/api-reference/usage/get-usage-series)
   for $0 billed and compare the before and after balance. The
   [balance endpoint](https://docs.capy.ai/api-reference/usage/get-usage-balance)
   requires whole-organization key access. Record the sanitized receipts,
   device ID, terminal result, and before/after amounts on the issue.

Stop on model rejection, a billing or credit change, unknown usage, or any
mismatch in device, message identity, or completion. Leave the schedule unloaded.
Capy's [model pricing](https://docs.capy.ai/models-and-pricing) lists Particle-1
as No ZDR. Keep all private repository access on hold pending the retention
review.

## Nightly loop after commissioning

After the repo-free proof and retention approval, use a standing Particle-1
thread in worktree mode on the Mac's existing local clones. Keep execution
local. Use a single scheduler. If Capy automations cannot target **This Mac**,
install `~/Library/LaunchAgents/com.jovie.capy-test-loop.plist` with
`StartCalendarInterval` at 02:00 local time and `RunAtLoad` false. Load it with
`launchctl` only after the 20-target pilot clears the same cost checks.

The scheduled command, `~/bin/capy-test-loop.sh`, must honor
`~/.capy-loop-off` before accessing Keychain or Capy. Queue one message per
local date with `clientKey` set to `capy-loop-YYYYMMDD`. Reuse the same thread,
key principal, and payload on retry. Record sanitized admission, terminal
status, and settled before/after usage. Stop future sends on rejection, any
credit drop, or unavailable usage proof. Use the sentinel to stop scheduled
sends while investigating and unload the job when retiring it.

The pilot covers 20 targets across the
[Jovie golden-path gaps](https://linear.app/jovie/issue/JOV-17046) and critical
flows in `apps/ovie`. Joby stays outside the pilot. Keep tests that build, pass
five runs in a row, and add coverage or kill a mutant. Reject snapshots,
tautologies, and mocks of the code under test. Mock all external API calls per
[JOV-17057](https://linear.app/jovie/issue/JOV-17057). Open at most one batched
PR per repository per day, linked to a Linear issue. The Capy loop has no
authority to merge, enqueue, or deploy.

Report the number of candidates written and kept, the PR link, before/after
Capy usage, and schedule status on the issue after the pilot.
