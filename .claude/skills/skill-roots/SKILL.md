---
name: skill-roots
description: Load Jovie skills from both portable SKILL.md roots. Use when swapping harnesses, when a loader only reads `.claude/skills` or only `.agents/skills`, or when a skill is missing from one root.
---

# skill-roots

Portable skills live in two catalog roots. Load both.

- `.claude/skills/*/SKILL.md`
- `.agents/skills/*/SKILL.md`

A harness that reads only one root misses skills. `nightly-test-agent` is under `.agents/skills/` only. Most Jovie-owned skills are under `.claude/skills/`. Shared names such as `eve` and `find-skills` exist in both roots.

Do not copy skills into a harness-only format. Do not delete either root.

Memory stays GBrain MCP. Work stays Linear. Landing stays the GitHub merge queue.
