---
name: next-linear
description: Take the next Jovie builder task from Linear only. Use when starting work, claiming a JOV issue, swapping harnesses, or when a host command such as `/next-linear` is unavailable.
---

# next-linear

Work comes from Linear. Do not start from Lanes ticks, kanban, or an open-PR walk.

## Intake

1. If the ask names `JOV-*` or a Linear URL, fetch that issue.
2. Otherwise list eligible Jovie issues and pick exactly one.
3. Read the description, comments, and acceptance criteria.
4. Set the issue In Progress before editing.

## After intake

- Memory: GBrain MCP. If MCP is down, record `gbrain-unavailable`. Do not use GBrain Local Read or Statsig from Linear or captain threads.
- Implement on a branch. Never push to `main`.
- Ship with `pr-ship`: open a PR, leave landing to the GitHub merge queue.

## Out of scope

Do not run `.claude/commands/orchestrate.md` as a work source.
Do not add a dispatcher, queue, or controller.
