# Lanes config review checklist

Use when changing `scripts/lanes/lane-rules.json`, `pr-wip-policy.json`, admission code, or doctor alerts.

- Any new cap names the shared resource it protects; a cap with no shared resource is rejected.
- Claim-key admission (JOV-17144): marketing/design sub-lanes size from live idle seats, not a static product sub-lane Todo target; publication gates on same claim-key conflict, not unrelated producer WIP counts.
- Doctor additions aggregate one finding per run when possible (see `claim-admission`).