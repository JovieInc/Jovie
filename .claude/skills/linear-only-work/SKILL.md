---
name: linear-only-work
description: Take factory work from Linear only. Use when Lanes, Ovie dispatch, kanban, backlog orchestrator, or open-PR walks would start builders instead of Linear.
---

# linear-only-work

Work intake is Linear. Host schedulers may still run; they are not the portable work source.

## Do

- Follow `next-linear` for issue intake and branch work.
- Ship with `pr-ship` through the GitHub merge queue.

## Not work sources (stay on main; do not delete)

- Lanes host timer (`scripts/lanes/lane_runner.py`)
- Ovie factory dispatch (`scripts/ovie-factory/dispatch.mts`)
- Backlog orchestrator (`scripts/backlog-orchestrator/`)
- Hermes kanban (`scripts/dispatch-kanban.sh`)
- Claude `/orchestrate` and `.claude/commands/orchestrate.md` as an intake walk

A harness swap claims the same issue in Linear; it does not inherit a lane slot or kanban card id.

## Do not add

Dispatchers, queues, or controllers.