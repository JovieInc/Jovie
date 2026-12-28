# Handover start check (JOV-17529)

`handover-start.mts` is a decision function, not a running monitor. The owner
that starts a session must call it at five minutes, not the hourly captain
watchdog. It does not send, schedule, create threads or change issues.

The owner supplies the session ID, attempt number, handover time and activity
timestamps in epoch milliseconds. Only include the agent's own actions. A
command counts when launched, not when it finishes. Reserve `work_reply` for
an actual response about the work, not a prompt, acknowledgement or status.
Supply `null` for incomplete or unavailable history, not an empty list.

On a verified first miss the decision requests Todo, a reason and one Gem
retry. A second miss requests failure and one alert. The owner must recheck
custody and record each handled session durably, so replay cannot duplicate
effects. Neither decision permits launching a cloud thread.

**Integration boundary:** `dispatch.mts` confirms a Linear delegate ID, not
a session ID. The [native integration](https://docs.capy.ai/integrations/linear)
creates the session and thread. The dispatcher has no confirmed session
activity feed, Gem launch binding or receipt store for these actions. Do not
infer a start from an active status, or perform recovery on an unverified
session. The synthetic replays test the policy only, not live recovery.
