# Product specs

Every feature or epic that changes what a customer sees gets a spec here before
build. The spec is the product proposal shape from
[`canon/PRODUCT.md`](../../../canon/PRODUCT.md) made concrete: evidence, a
competitor benchmark, two architecture shapes, runnable done checks, and a
dated prediction the loop is scored on.

The loop that writes and reviews specs is
[`.claude/skills/product-design-loop`](../../../.claude/skills/product-design-loop/SKILL.md).

## Files

- `_TEMPLATE.md`: copy it to `<slug>.md`.
- `<slug>.md`: one spec. Link it from the Linear issue with a `Spec:` line,
  the same way `Design brief:` works.
- `scorecard.jsonl`: one row per loop run. The loop's self-improvement reads it.

## Statuses

`draft` → `in-review` → `ready` → `building` → `shipped`, or `killed` at any
point. Only `ready` and later may be handed to engineering.

## The bar

`scripts/product/spec-check.mjs` enforces it in CI whenever a spec changes.

- `draft`: valid frontmatter.
- `in-review` and later: all ten sections filled, no `TODO`, `TBD` or `<...>`
  placeholders, at least one `direct:` evidence line, two or more options, two
  or more linked competitor rows, and at least one backticked check in the
  done contract.
- `ready` and later: each review score at least 7 of 10, the adversarial pass
  `pass`, and a complete prediction with a `measure_by` date.
- `shipped`: `outcome` is `pending` until the retro, then `hit`, `miss` or
  `inconclusive`.

The bar only ratchets up. The loop may propose raising it; it may never lower
it in the same change that makes a spec pass.

Run it locally with `pnpm spec:check`. `pnpm spec:check --report` prints loop
health: specs by status, review rounds, and prediction hit rate.
