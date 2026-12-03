# Review-Findings Ledger

Design/code review findings get classified and **encoded at the system
layer** — findings never die as one-off PR comments. Founder directive
2026-11-19 ("reviews raise the baseline"). The process and classification
taxonomy live in
[`docs/design-system/REVIEW_FINDINGS_ENCODING.md`](../../docs/design-system/REVIEW_FINDINGS_ENCODING.md).

## Files

- `findings.jsonl` — the ledger. Append-only, one JSON object per line.
  A finding encoded at the `token` or `lint` layer carries its own deterministic rule
  (see "Rule fields" below) — the finding IS the rule, so there is no
  second rules file to drift.
- `scripts/lint-review-findings.mjs` — the deterministic check
  (`pnpm lint:review-findings`). Informational by default; `--strict` is
  the promotion target for CI.

## Entry schema (`findings.jsonl`)

| field         | required | notes                                                            |
| ------------- | -------- | ---------------------------------------------------------------- |
| `id`          | yes      | `RF-NNNN`, monotonic                                              |
| `date`        | yes      | `YYYY-MM-DD`                                                      |
| `finding_class` | yes    | stable kebab slug, e.g. `design/all-caps-wide-tracking`           |
| `layer_encoded` | yes    | one of `token` \| `component` \| `lint` \| `visual` \| `env` \| `doc` |
| `pr_url`      | yes      | PR URL where the finding was made; `null` for findings sourced outside a PR (cite the source in `notes`) |
| `notes`       | yes      | what was found, where it was encoded (rule id / test path / doc section), evidence |

### Rule fields (static token and lint encodings)

| field         | required | notes                                                     |
| ------------- | -------- | --------------------------------------------------------- |
| `rule_pattern` | for a static rule | single-line regex source scanned over apps/web/{components,app} .ts/.tsx (tests excluded, stories scanned — same conventions as the design-system count ratchets) |
| `rule_status` | no       | `shadow` (default) \| `enforced` \| `planned`             |
| `rule_title`  | no       | human label; defaults to `finding_class`                   |
| `rule_source` | no       | canonical id the rule implements, e.g. `ASR-022` — cite ids, never restate them |

Use `"encoded": false` while an encoding is pending. Existing rows default to
encoded. Record the encoding as a new row when it lands.

## How to append

1. Append one line to `findings.jsonl` (valid JSONL — the lint validates
   integrity on every run, so a malformed append fails loudly).
2. Classify the finding per
   [`REVIEW_FINDINGS_ENCODING.md`](../../docs/design-system/REVIEW_FINDINGS_ENCODING.md)
   and encode it in the **same or a linked auto-merging PR** — a token rule,
   a colocated test, a lint pattern, a Storybook state, an env fixture, or
   (last resort) a doc.
3. For a static token or lint encoding, add the `rule_pattern` fields to the entry.
4. Reference the encoding (test path, doc section) in `notes`.
5. Run `pnpm lint:review-findings` to confirm ledger integrity + rule health.

## Repeat-finding rate

The lint reports the repeat rate for each class in text and JSON. The
denominator is all findings in the class. The numerator is findings after the
first encoded occurrence, ordered by date with ledger order breaking same-day
ties. A class awaiting its first encoding reports a null rate.

A rate above 0 after encoding means the guardrail has a hole: **fix the
guardrail** (the rule/test that should have caught it) before adding more
rules for the same class.

## Rule lifecycle

- `shadow` — report only; the default lint run exits 0.
- `enforced` — the CI step runs `pnpm lint:review-findings --strict`, which
  fails on hits. A rule reaches `enforced` autonomously once the
  informational check has **at least 20 CI runs or 7 days of evidence**, with
  **zero confirmed false positives** and recorded pre-existing hits resolved.
  Use the non-required CI run history and its JSON reports as evidence. The
  owning automation records that evidence in a promotion PR before changing
  rule status or required-check configuration.
- Demote or delete a rule at a false-positive rate > 2% or when it has not
  matched across two consecutive quarterly prunes.
- Encoded checks are deterministic patterns only — never an AI-taste merge
  gate. Pen-first Tim taste approvals are unchanged.
