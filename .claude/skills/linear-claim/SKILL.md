---
name: linear-claim
description: Claim builder work through Linear, not host lane adapters. Use when codex_lane, claude_lane, cloud_lane, or hyperagent_lane would pick the next builder.
---

# linear-claim

The portable claim is a Linear issue in progress on your identity, not a lane binary slot.

## Claim

1. Pick or receive a `JOV-*` issue (`next-linear`).
2. Set status In Progress and assign yourself in Linear when the harness allows.
3. Branch from `main`, implement, open a PR (`pr-ship`).

## Lane adapters (stay on hosts)

`scripts/lanes/codex_lane.py`, `claude_lane.py`, `cloud_lane.py`, `hyperagent_lane.py`
map builders to host tooling. A swapped harness does not execute those binaries to
“claim” work; it reads the same Linear issue.

## Do not add

New lane adapters or a dispatcher that hides Linear assignment.
