---
paths: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.mjs", "**/*.cjs"]
---

# Anti-slop ratchets

CI (`ci-slop-guard`, required through PR Ready) runs `JovieInc/ci/actions/slop-guard`; policy lives in JovieInc/ci, this repo owns only the shrink-only `config/slop-guard/baseline.json`. Fix the offender; never add to the baseline.

- Size: no new source file over 500 lines (tests 1000); a baselined file may not grow.
- Pass-through: no file that only re-exports or forwards to one call; real boundaries carry `// boundary: <reason>`.
- Single implementation: no interface or abstract class with one implementation and no test double.
- Dead code: knip reports no new unused file, export or type.
- Duplication: jscpd reports no new duplicated block.
- Prefix sprawl: no directory with more than 8 files sharing a `prefix-`.

## Prose ratchet

A rule code could enforce belongs in code, not in text every agent reads. `node scripts/anti-slop/prose-ratchet.mjs` (anti-slop lane) keeps three per-file counts shrink-only, with baselines in `scripts/anti-slop/prose-ratchet/`:

- Sync comments: a code comment saying two things must match, without naming the test or type that holds it. Derive one value from the other (`z.enum(VALUES)`, `(typeof REGISTRY)[number]`, an exhaustive `satisfies`).
- Prose rules: an imperative line in an agent doc (AGENTS, canon, `.claude/rules`, PR_FLOW) that names no enforcer. Link the lint, test, hook or script that enforces it; turn it into one; or mark a real judgment call `<!-- judgment -->` so its reason stays readable.
- Registry docs: a hand-kept `docs/` map, registry, inventory or index that restates code. Generate it or delete it.

After paying debt down, run the script with `--write` to lower the baselines.
