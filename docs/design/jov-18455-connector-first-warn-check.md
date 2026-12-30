# Design — connector-first warn check (JOV-18455)

| Field | Value |
| --- | --- |
| Status | Design (pressure-test before implementation) |
| Linear | [JOV-18455](https://linear.app/jovie/issue/JOV-18455) |
| Owner | Agent platform / CI |
| Date | 2026-12-29 |

## Problem and trigger

Fleet agents reach third-party services through brittle paths—headed browser
or computer-use automation, paste-in handoffs to Tim, or one-off agent relays—
even when an official MCP connector or maintained CLI already exists. The YC
agent workflow was reachable through Lola and paste-ins for weeks while an
official Y Combinator MCP connector existed.

This design adds **instruction, detection, registry, and remediation routing**
without blocking merges. Required checks stay unchanged.

## Goals and non-goals

**Goals**

- Teach connector-first service access in the always-loaded agent core.
- Warn on PRs when changed agent surfaces prescribe a bypass for a registered
  service.
- Maintain a append-friendly registry Grok Bot’s Monday audit can extend.
- File one deduplicated Linear fix per `(service, surface)` that routes work
  through a shared service-access adapter instead of one-off prose patches.
- Measure precision before any promotion to blocking.

**Non-goals (this issue)**

- Blocking CI or branch protection.
- Replacing Composio/Cursor host connectors at runtime.
- Auto-editing skills or auto-merging adapter PRs.
- Shipping product/runtime code in the first slice (registry + detector + warn
  wiring only).

## Architecture (four layers)

```text
┌─────────────────────────────────────────────────────────────────┐
│ AGENTS.md core (Pre-generation) — positive connector-first rule │
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│ canon agent-service-connectors registry — service → connector/CLI  │
│ (Monday Grok Bot audit appends rows; validate in CI)              │
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│ scripts/agent-context/connector-first-warn.mjs                    │
│ scan changed instruction surfaces → match bypass ⊗ registry       │
└───────────────────────────────┬─────────────────────────────────┘
                                │ exit 0 always (warn-only)
┌───────────────────────────────▼─────────────────────────────────┐
│ GitHub: ::warning + step summary + findings JSONL artifact        │
│ Optional: upsertLinearIssueByTitleFingerprint (remediation:)    │
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│ packages/agent-service-access/<service>.ts — one adapter / service│
│ skills/runbooks import adapter; warning clears when wired         │
└─────────────────────────────────────────────────────────────────┘
```

Follow **every-layer fixes** (JOV-16988): the rule teaches the right default,
the registry makes “official path” machine-readable, the detector catches
regressions, filing forces a reusable adapter, and adapters remove the need for
repeated guardrails.

---

## 1. Pre-generation rule (AGENTS.md core)

**Placement:** extend the existing `## Pre-generation` section in `AGENTS.md`
(split shard: `scripts/agent-context/agents-split-manifest.json`). Do not
duplicate into every skill; skills link here for escalation only.

**Proposed positive text** (subject to skill A/B when merged — JOV-18435):

```markdown
**Connector-first service access:** When a step reads or writes a third-party
product (mail, chat, issue tracker, forge, calendar, payments, social, etc.),
use that product's official MCP connector or the repo's documented CLI for the
operation. Load the canon agent-service-connectors registry (JSONL, slice 1)
when the service is unclear. Use browser automation, computer-use, WebFetch against signed-in UI,
paste-in handoffs to Tim, or spawn another agent only when no registered
connector or CLI covers the step, and say which gap you verified in the PR or
thread. Signed-out local HTML fixtures and design captures follow
`docs/agents/agent-browser.md`; they are not production service access.
```

**Relationship to existing guidance**

- `docs/agents/agent-browser.md` — allowed for Storybook/synthetic signed-out
  reads; detector must not flag those paths when scoped correctly.
- `.claude/rules/gstack.md` — Playwright-only browsing; reinforces “browser is
  not default service API.”
- `canon/ENGINEERING.md` capability sourcing — strategic; this rule is
  operational for agent prose and workflows.

---

## 2. Detector

### 2.1 Implementation shape

New module family under `scripts/agent-context/` (same ownership as
`retired-mcp-guard.mjs` and `first-attempt-invariants.mjs`), not a blocking
`scripts/invariants/` gate until precision is proven:

| Artifact | Role |
| --- | --- |
| `connector-first-patterns.mjs` | Exported pattern sets + allowlists |
| `connector-first-warn.mjs` | CLI: diff scan, findings, GH annotations |
| `connector-first-warn.test.mjs` | Fixture positives/negatives |
| `connector-first.config.json` | `mode: "warn-only"`, caps, promote flag |

Entry point:

```bash
node scripts/agent-context/connector-first-warn.mjs \
  --base origin/main \
  [--files path1,path2] \
  [--out pr-artifacts/connector-first]
```

### 2.2 Files scanned

Only **changed** paths in the PR diff (same `changedFiles` helper as
`scripts/ci-fast-lanes.mjs`), filtered to instruction surfaces:

| Glob / path | Rationale |
| --- | --- |
| `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` | Core entry |
| `.cursor/rules/**/*.{md,mdc}` | Cursor agent rules |
| `.claude/rules/**/*.md` | Scoped Claude rules |
| `.claude/skills/**/SKILL.md`, `.claude/skills/**/references/*.md` | Skills |
| `.agents/skills/**/SKILL.md` | Vendored gstack skills |
| `docs/agents/**/*.md` | Agent workflows |
| `docs/runbooks/**/*.md` | Runbooks |
| `docs/design/**/*.md` | Agent-facing design (optional: warn-only for `browser` examples) |
| `apps/eve-pilot/agent/instructions.md` | Eve pilot |
| `scripts/lanes/**/*.py` (prompt strings only) | Lane routine prompts |
| `.mcp.json`, Cursor MCP config (see retired-mcp-guard) | MCP config (miswired servers) |

**Exclude by default:** `**/*.test.*`, `**/__tests__/**`, `CHANGELOG.md`,
generated `SKILL.md` without a matching `.tmpl` change (same policy as gstack
merge conflicts), `apps/web/**` product code (unless path is explicitly added
later).

### 2.3 Bypass patterns (what counts as non-connector access)

Patterns are line-oriented with file-level context windows (paragraph or
Markdown section) to reduce noise. Each hit must also match a **service alias**
from the registry (§3).

| Class | Intent | Example signals |
| --- | --- | --- |
| `browser-automation` | Drive vendor UI | `playwright`, `pnpm exec playwright`, `computerUse`, `RecordScreen`, `headless browser`, `mcp__claude-in-chrome`, gstack `$B` / `browse` binary (banned in Jovie but still scanned), “open … in Chrome and click” |
| `paste-in-handoff` | Tim as human API | `paste`, `ask Tim to`, `send Tim`, `Tim's mailbox`, `hand off to Tim`, `Lola` when paired with YC/apply context |
| `agent-relay` | Subagent instead of connector | `CreateAgent` / `SendToAgent` / “spawn an agent to” when the surrounding section names a registered service |
| `unauthenticated-fetch` | Scrape signed-in UI | `WebFetch(` + login-gated host from registry `webHosts` |

**Service mention:** match registry `aliases` (case-insensitive word boundary).
Require **co-occurrence** within N lines (default 12) or the same Markdown
heading section between a bypass class pattern and a service alias.

### 2.4 False-positive controls

| Control | Mechanism |
| --- | --- |
| Registry gate | No warning unless the service row exists and `status` is `active` |
| Negation | Skip lines matching `\b(do not|don't|never|avoid|banned)\b` … bypass verb within 80 chars |
| Signed-out browser carve-out | Paths under `docs/agents/agent-browser.md` semantics: allow `agent:read`, `agent:screens`, `127.0.0.1`, `storybook-static` without service alias |
| Connector-first ignore | HTML comment `<!-- connector-first:ignore reason -->` or `connector-first:ignore` on preceding line (logged in finding `suppressed`) |
| Official path present | If same section also matches `connectorFirstPatterns` (MCP namespace, `CallDynamicTool`, `gh `, `origin `, documented CLI), downgrade to info or skip |
| Fixture mode | Test fixtures under `scripts/agent-context/fixtures/connector-first/` |

### 2.5 Finding record

Schema `jovie.connector-first-finding/v1` (JSONL per PR):

```json
{
  "kind": "finding",
  "schema": "jovie.connector-first-finding/v1",
  "file": "docs/agents/example.md",
  "line": 42,
  "service": "y-combinator",
  "class": "paste-in-handoff",
  "match": "ask Tim to paste",
  "connector": { "mcp": "Y-combinator", "cli": null },
  "fingerprint": "connector-first:y-combinator:docs/agents/example.md"
}
```

---

## 3. Registry

### 3.1 Location and format

**Path:** canon/agent-service-connectors.jsonl (new file, slice 1).

Rationale: canon data with validation alongside `canon/invariants.jsonl` and
`canon/automation-registry.jsonl`; agents already load canon by policy.

Line 1: header object. Each following line: one service.

```json
{"schema":"jovie-agent-service-connectors/v1","updatedAt":"2026-12-29"}
```

```json
{
  "id": "y-combinator",
  "status": "active",
  "displayName": "Y Combinator",
  "aliases": ["y combinator", "yc", "ycombinator", "apply yc"],
  "connector": {
    "mcpNamespace": "Y-combinator",
    "preferredTools": ["search_entities", "get_guide"],
    "cli": null
  },
  "webHosts": ["apply.ycombinator.com", "ycombinator.com"],
  "notes": "Official MCP; do not drive apply flow in browser.",
  "owner": "agent-platform",
  "lastVerifiedAt": "2026-12-29",
  "verifiedBy": "grok-bot-audit"
}
```

| Field | Required | Purpose |
| --- | --- | --- |
| `id` | yes | Stable key for fingerprints and adapters |
| `status` | yes | `active` \| `deprecated` \| `investigate` |
| `aliases` | yes | Detector + doc grep |
| `connector.mcpNamespace` | one of MCP/CLI | Host MCP namespace (Cursor/Composio) |
| `connector.cli` | one of MCP/CLI | e.g. `gh`, `origin`, `pnpm jovie` |
| `connector.preferredTools` | no | Hints for skills |
| `webHosts` | no | `unauthenticated-fetch` detection |
| `notes` | no | Human + Monday audit |
| `owner` | yes | Team/agent accountable |
| `lastVerifiedAt`, `verifiedBy` | yes | Staleness checks |

### 3.2 Validation

validate-service-connectors script under scripts/agent-context/ (thin wrapper, slice 1):

- JSONL parse, unique `id`, non-empty aliases, at least one of MCP or CLI.
- `mcpNamespace` must not appear in `RETIRED_MCP_NAMES`
  (`retired-mcp-guard.mjs`).
- Run in `pnpm agent-context:check` or cheap CI lane when the file changes.

### 3.3 Who appends

| Actor | Action |
| --- | --- |
| **Monday Grok Bot audit** | Append or bump `lastVerifiedAt`; add rows for newly shipped MCP plugins |
| **Agents on connector-first warnings** | May add `investigate` rows via PR; do not mark `active` without verification |
| **Humans** | Deprecate stale rows (`status: deprecated`) instead of deleting (preserve fingerprints) |

No secrets in the registry—only names of namespaces and CLIs.

---

## 4. Warn-only CI wiring

### 4.1 Placement

**Workflow:** extend `.github/workflows/source-validation.yml` (or
`pr-size-guard.yml` cheap pass) with a dedicated step:

`Connector-first instruction check (advisory)`

Properties:

- `continue-on-error: true` **not** needed if the script always `exit 0` in
  warn mode.
- Not listed in `.github/BRANCH_PROTECTION.md` or merge queue required checks.
- Register automation id `github:jovie:connector-first-warn` in
  `canon/automation-registry.jsonl` with `critical: false`.

### 4.2 How warnings surface

Mirror `scripts/invariants/marketing-critic/run.mjs`:

1. `::warning title=connector-first/<service>::file:line message` (cap 40 per
   run).
2. Append Markdown summary to `GITHUB_STEP_SUMMARY`.
3. Upload PR artifacts under connector-first/ (findings JSONL + summary.md) as a
   workflow artifact for calibration.
4. Optional follow-up: PR comment via existing bot only when
   `findings.length > 0` and not spamming (reuse dedupe file on head SHA).

**Never** set `process.exitCode = 1` while `connector-first.config.json`
`mode` is `warn-only`. Harness errors emit a single warning and still exit 0
(same as marketing-critic shadow).

### 4.3 Local development

```bash
pnpm agent-context:connector-first -- --base origin/main
```

Add script alias in root `package.json` next to `agent-context:check`.

---

## 5. Warning-to-fix automation

### 5.1 Linear filing (deduped)

Use `scripts/lib/linear-issue-intake.mjs`:

- `upsertLinearIssueByTitleFingerprint`
- Fingerprint: `connector-first:<serviceId>:<repo-relative-path>`
- Label: `remediation:connector-first:<serviceId>:<digest>` via `remediationKey()`
- Title: `Connector-first: route <service> through MCP/CLI (<path>)`
- Body: finding excerpt, registry row, link to this design, acceptance
  criteria (adapter wired + prose updated).

**Idempotency:** second run on same PR updates the open issue (no duplicate).
Rerun after adapter merge closes or updates the issue when the detector is
clean (optional `closeLinearIssueByFingerprint` when findings absent and head
contains adapter import—phase 2).

**Guardrails:** respect `REMEDIATION_TRIGGERS_DISABLED`; dry-run in forks
without `LINEAR_API_KEY`.

### 5.2 Shared service-access adapter (concrete)

**Not** `packages/agent-transport-contracts/work-order-adapters.ts` (JOV-7703
dispatch envelopes). **New** package for **agent instruction-time and script-time**
access patterns:

**Location:** `packages/agent-service-access/`

```text
packages/agent-service-access/
├── README.md
├── index.ts                 # getServiceAccess(id), listRegistered()
├── types.ts                 # ServiceAccessAdapter interface
├── registry.ts              # reads agent-service-connectors registry
├── y-combinator.ts          # one module per active service
├── linear.ts
├── github.ts
└── __tests__/
```

**Interface** (TypeScript; scripts may use a thin `.mjs` façade):

```typescript
export type ServiceAccessAdapter = {
  readonly serviceId: string;
  /** MCP namespace or CLI availability for this runtime */
  availability(): Promise<{
    mcpNamespace?: string;
    cli?: string;
    ready: boolean;
    reason?: string;
  }>;
  /** Documented tool/CLI mapping for skills — no secrets */
  routingGuide(): string;
  /** Optional: invoke read-only probe (used in tests / doctor command) */
  probe?(): Promise<{ ok: boolean; detail: string }>;
};
```

**Backing:** each adapter names the MCP namespace (host provides auth) or CLI
binary (`gh`, `origin`, `pnpm jovie`, etc.). Production outbound writes still
obey FLEET authority and skill-specific server boundaries (cf. brand-deals
Inbox writes through `emitBrandDealOpportunity`).

### 5.3 Call-site migration

| Surface | Migration |
| --- | --- |
| Skills / runbooks | Replace bypass instructions with “call `getServiceAccess('y-combinator').routingGuide()`” or static imported guide string sourced from adapter |
| Lane Python prompts | Reference adapter-generated snippet file checked into `docs/agent-context/snippets/` (generated in CI from adapters—phase 2) |
| New workflows | PR template checkbox: “Uses service-access adapter for external APIs” |

**Warning clears when:**

1. The changed file no longer matches bypass ⊗ service for that section, **or**
2. The file imports/mentions the adapter module (`@jovie/agent-service-access/<id>`) in the same section as the service, **or**
3. A scoped `connector-first:ignore` with linked Linear waiver id (discouraged).

### 5.4 Fix issue content (template)

- Link to finding + PR that introduced it.
- Require adapter PR (or extension of existing adapter) rather than editing
  only the flagged sentence.
- Parent label: `agent-platform` / project as routed by Linear intake.

---

## 6. Failure modes and abuse

| Risk | Mitigation |
| --- | --- |
| **Noise / false positives** | Shadow mode + JSONL calibration; tune co-occurrence window; weekly precision metric; ignore comments audited |
| **Stale registry** | `lastVerifiedAt` > 90 days → warn in Monday audit; `status: investigate` suppresses connector-first warnings until verified |
| **Adapter down / MCP auth missing** | `availability().ready === false` → skill prose routes to explicit user reconnect; **no** silent browser fallback; detector does not fire on “connector unavailable” troubleshooting text if phrased as failure handling |
| **Secrets** | Registry and findings contain no tokens; adapters never log MCP payloads; follow `ops/registry/credentials.json` labels |
| **Cost** | Prefer host MCP over Composio Instant (`packages/api-client/providers.json` blocks uncapped Composio Instant); filing is cheap; optional `probe()` disabled in CI |
| **Registry spam** | PR review + validate-service-connectors; only Grok Bot audit auto-append to `active` |
| **Warning fatigue** | Cap annotations per run; one Linear issue per path/service; collapse duplicate findings in summary |
| **Malicious ignore comments** | `connector-first:ignore` requires `reason` + issue id in comment; lint in validator |

---

## 7. Success metrics

| Metric | Source | Target (8 weeks post-ship) |
| --- | --- | --- |
| Precision on fixture suite | unit tests + labeled corpus | ≥ 0.90 precision, ≥ 0.85 recall |
| Actionable warnings per PR | findings JSONL | trending down after adapter lands |
| Time-to-adapter for filed issues | Linear cycle time | median < 7 days |
| Repeat bypasses for same service | fingerprint counts | ↓ week over week |
| Registry freshness | `lastVerifiedAt` | 100% active rows < 90d |
| Paste-in / browser YC paths | manual audit | 0 in `docs/agents` and `.claude/skills` |

**Acceptance tests (from Linear)**

1. Seeded fixture skill using browser for a registered service → warning +
   single Linear fix on first run; second run updates same issue.
2. CI job green; check absent from required statuses.

---

## 8. Minimal first slice (≤ ~500 LOC implementation)

Ship in one PR series; **slice 1** is deliberately small:

| Deliverable | LOC budget | Notes |
| --- | --- | --- |
| agent-service-connectors registry | ~40 | Seed: y-combinator, linear, github |
| validate-service-connectors script | ~80 | Called from agent-context check |
| `connector-first-patterns.mjs` | ~120 | Patterns + allowlists |
| `connector-first-warn.mjs` | ~180 | Diff scan, findings, GH warnings |
| `connector-first-warn.test.mjs` | ~80 | YC positive + agent-browser negative |
| CI step in source-validation | ~20 | Advisory only |
| **Defer slice 2** | — | Linear filing, `packages/agent-service-access`, AGENTS.md rule text change (needs A/B), Monday audit hook |

**Slice 1 does not** edit `AGENTS.md` (skill eval gate); lands detector + registry only. Slice 2 adds pre-generation text, filing, and first adapter (`y-combinator`).

---

## 9. Open questions

1. **Composio vs native MCP:** When both `Composio` search and a native namespace exist (e.g. Gmail), does the registry prefer native, Composio, or list both with priority?
2. **Lane Python prompts:** Should lane runner extract string literals for scanning, or require a sidecar `.md` for every external-service prompt?
3. **PR comment bot:** Use existing jovie-bot comment path or summary-only for v1?
4. **Blocking promotion:** What precision/recall threshold and who signs (`ci-owners` vs Tim) before any required check?
5. **Adapter code in app vs package:** Should runtime product code ever import `agent-service-access`, or agents-only?
6. **YC / Lola:** Is Lola always an alias for `y-combinator`, or a separate `agent-relay` target?
7. **Hyperagent / retired MCP:** Confirm Hyperagent remains `retired-mcp-guard` only (no connector row).
8. **Cross-repo skills:** Scan only Jovie repo paths, or also vendored gstack upstream on sync?

---

## 10. Pressure-test checklist (Tim / review)

- [ ] Positive rule text is actionable without legal negatives dominating.
- [ ] YC paste-in fixture would warn; Storybook `agent:read` would not.
- [ ] Registry append path for Monday audit is obvious and validated.
- [ ] CI cannot block merge accidentally (mode + workflow placement).
- [ ] Linear fingerprint scheme matches existing remediation labels (length).
- [ ] Adapter package name and boundary with JOV-7703 transport are clear.
- [ ] First slice LOC bounded; filing deliberately deferred or included per Tim preference.

---

## References

- `scripts/agent-context/retired-mcp-guard.mjs` — instruction surface scan list
- `scripts/invariants/marketing-critic/run.mjs` — warn-only CI pattern
- `scripts/lib/linear-issue-intake.mjs` — fingerprint upsert
- `scripts/time-bomb/scan.mjs` — `issuePlan` fingerprint shape
- `docs/agent-context/README.md` — context layers
- `.claude/skills/brand-deals/references/connector-routing.md` — connector poll pattern
- `packages/api-client/providers.json` — Composio Instant block policy

Pre-flight receipt: f81e4e73f5c2 · JovieInc/ci@70c9c9720df7