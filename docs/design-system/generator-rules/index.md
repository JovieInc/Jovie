# Generator rules (JOV-16948 audit + governance)

**Inheritance:** [JOV-16986](https://linear.app/jovie/issue/JOV-16986) · **Parent:** [JOV-16948](https://linear.app/jovie/issue/JOV-16948)

Agents **build from these positive patterns first**. Each rule has one markdown file,
one primitive or helper owner, a short correct example, explicit anti-patterns,
and the **CI check name** that enforces it. Machine index:
[`registry.json`](./registry.json). Human ship path:
[`INVARIANTS_TO_CODE.md`](../INVARIANTS_TO_CODE.md).

Summer (`bc-2d5ea8a1`) owns product code for audit items 1–15; this folder owns
agent inheritance only. Rule text tracks Summer PRs — coordinate on Linear when
a check or primitive changes.

| # | Rule | File | Primary CI |
|---|------|------|------------|
| 1 | Focus ring | [01-focus-ring.md](./01-focus-ring.md) | `undefined-custom-properties` / `no-raw-focus-ring-suppression` |
| 2 | Focus return | [02-focus-return.md](./02-focus-return.md) | `modal-focus-boundary` |
| 3 | Button loading + hit areas | [03-button-loading-hit-areas.md](./03-button-loading-hit-areas.md) | `touch-target-ratchet` |
| 4 | No inserted content | [04-no-inserted-content.md](./04-no-inserted-content.md) | `layout-stability-policy` |
| 5 | Links, not `router.push` | [05-links-not-router-push.md](./05-links-not-router-push.md) | `shell-ia` / `ovie-ia-registry` |
| 6 | Shared date + plural | [06-shared-date-plural.md](./06-shared-date-plural.md) | `format-relative-date` |
| 7 | Count consistency | [07-count-consistency.md](./07-count-consistency.md) | `canonical-nav-metric-ratchet` |
| 8 | Truthful empty states | [08-truthful-empty-states.md](./08-truthful-empty-states.md) | `component-family-ratchet` (empty) |
| 9 | Two-item accordions | [09-two-item-accordions.md](./09-two-item-accordions.md) | `layout-stability-policy` (FAQ) |
| 10 | All-state contrast | [10-all-state-contrast.md](./10-all-state-contrast.md) | `computed-contrast` |
| 11 | Retire `text-3xs` | [11-retire-text-3xs.md](./11-retire-text-3xs.md) | `text-3xs-retire-ratchet` |
| 12 | Sentence case | [12-sentence-case.md](./12-sentence-case.md) | `no-uppercase-ratchet` |
| 13 | Ellipsis `…` | [13-ellipsis.md](./13-ellipsis.md) | `lint-ui-feel` / `straightPunctuation` |
| 14 | No native `title` tooltips | [14-no-native-title-tooltips.md](./14-no-native-title-tooltips.md) | `native-title-tooltip-ratchet` |
| 15 | No tooltip shortcuts | [15-no-tooltip-shortcuts.md](./15-no-tooltip-shortcuts.md) | `design:tooltip-copy:check` |
| 16 | Component governance | [16-component-governance.md](./16-component-governance.md) | `component-governance-ratchet` |

**Loaders:** [`docs/agents/design-system.md`](../../agents/design-system.md) (AGENTS shard),
[`.claude/rules/ui.md`](../../../.claude/rules/ui.md),
[`.cursor/rules/ui-generator-rules.mdc`](../../../.cursor/rules/ui-generator-rules.mdc),
Symphony/Codex `DESIGN_LOOP_CONTRACT` in `scripts/lanes/lane_runner.py`.