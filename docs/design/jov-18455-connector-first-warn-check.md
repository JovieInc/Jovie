# Design — connector-first instruction check (JOV-18455)

| Field | Value |
| --- | --- |
| Status | Design v2 (post–[#30259](https://github.com/JovieInc/Jovie/pull/30259) adversarial review) |
| Linear | [JOV-18455](https://linear.app/jovie/issue/JOV-18455) |
| Owner | Agent platform / CI |
| Date | 2026-12-30 |

## Problem and trigger

Fleet agents reach third-party services through brittle paths—headed browser
or computer-use automation, paste-in handoffs to Tim, or one-off agent relays—
even when an official MCP connector or maintained CLI already exists. The YC
agent workflow was reachable through Lola and paste-ins for weeks while an
official Y Combinator MCP connector existed.

Tim's benchmark (Lauren Tan's factory model): **mechanical checks fail closed**;
agents self-verify before push; CI is a disposable telemetry mirror, not the
primary defect-prevention layer (OS Law 5/9). v1 of this design inverted that
with warn-only CI first and a hollow per-service adapter package—corrected below.

## Goals and non-goals

**Goals**

- Put connector-first behavior **left of generation**: compact `AGENTS.md` rule,
  `pnpm jovie preflight "<ask>"`, and `pnpm preflight:changed` (enforce locally).
- Machine-readable registry with **live MCP tool validation** (no hallucinated
  tool names).
- Deterministic detector wired into `first-attempt-invariants.mjs` measurement
  and a **short fail-closed ratchet** after shadow calibration.
- Post-merge on `main`: one deduped Linear remediation issue **per `serviceId`**
  (not per PR path); call sites attached as evidence.
- Converging dynamics: warnings clear only when the bypass text is removed or a
  bounded waiver expires—never by mentioning a module name.

**Non-goals**

- Per-service TypeScript adapter boilerplate under `packages/agent-service-access/`.
- Filing Linear issues from `pull_request` CI (phantom issues on abandoned PRs).
- A fictional "Monday Grok Bot audit" automation row (not in
  `canon/automation-registry.jsonl`; `node-runtime-freshness` forbids ad-hoc
  watchers).
- Replacing Composio/Cursor host connectors at runtime.

## Architecture (left-shift first)

```text
┌──────────────────────────────────────────────────────────────────┐
│ 1. AGENTS.md core (~2 lines, <6 000 B total) + jovie preflight    │
│    Surface registry row / MCP namespace before the agent writes     │
└───────────────────────────────┬──────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────┐
│ 2. pnpm preflight:changed — connector-first check (RUN_MODE=enforce)│
│    Same module as retired-mcp-guard lane in preflight-changed.mjs   │
└───────────────────────────────┬──────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────┐
│ 3. first-attempt-invariants.mjs — first-commit violation metrics  │
└───────────────────────────────┬──────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────┐
│ 4. canon/agent-service-connectors.jsonl + validate (MCP catalog) │
└───────────────────────────────┬──────────────────────────────────┘
                                │
┌───────────────────────────────▼──────────────────────────────────┐
│ 5. scripts/agent-context/connector-first-check.mjs (detector)      │
└───────────────────────────────┬──────────────────────────────────┘
                                │
          ┌─────────────────────┴─────────────────────┐
          │ PR: ::warning + artifact (shadow / warn)   │
          │ preflight: exit 1 when ratchet armed        │
          │ push main: Linear per serviceId + close    │
          └────────────────────────────────────────────┘
```

**Shared routing module (one place, not N adapters):**

- **MCP-backed agent prose:** registry rows only; agents discover tool schemas
  via `GetDynamicTools` / host MCP—no per-service `.ts` files.
- **Executable CLI/HTTP in repo scripts:** extend `packages/api-client` with
  typed wrappers (quotas, breakers, `providers.json` policy)—not a parallel
  HTTP layer.

Reader module: a single service-connectors loader under scripts/agent-context/
(load registry, resolve by alias, format routing blurb for preflight and skills).

---

## 1. Pre-generation rule (`AGENTS.md` core)

**Placement:** `## Pre-generation` shard in `scripts/agent-context/agents-split-manifest.json`.
**Budget:** `AGENTS.md` is **5 706 bytes** today; hard ceiling **6 000** in
`scripts/agent-context/check.mjs` / merge budget. Replace or trim ~**180 bytes**
elsewhere before adding text. Update `agents-sections.json` hash; ship rule text
only after JOV-18435 blind A/B.

**Proposed text (compact, ~220 bytes):**

```markdown
**Connector-first:** For third-party products, use the canon
agent-service-connectors registry and that service's MCP namespace or documented
CLI before browser, computer-use, paste-in handoffs, or agent relays. Enforced
by `pnpm preflight:changed` (`connector-first-check.mjs`).
```

**`pnpm jovie preflight "<ask>"`:** When the ask names a vendor or matches a
registry alias, print the active row (`mcpNamespace`, `cli`, `notes`) and
remind the agent to call `GetDynamicTools` for the namespace—before any plan
or code generation.

**Relationship:** `docs/agents/agent-browser.md` (signed-out fixtures),
`.claude/rules/gstack.md` (Playwright browse is not a service API),
`packages/api-client/providers.json` (prefer native MCP over Composio Instant).

---

## 2. Detector (`connector-first-check.mjs`)

### 2.1 Files scanned

**PR / preflight:** changed paths only (same helper as `scripts/ci-fast-lanes.mjs`).

| Surface | Include |
| --- | --- |
| `AGENTS.md`, rules, skills, `docs/agents/**`, `docs/runbooks/**` | yes |
| `docs/design/**` | **no** (meta-design noise; this doc excluded) |
| `scripts/**/*.{mjs,ts,py}` | **yes** (browser/host bypasses in automation) |
| `apps/web/**`, `workers/**` | phase 2 unless diff touches agent-facing strings |

**Post-merge `main` scan:** full instruction surfaces above (opens/closes Linear);
not diff-only—reconciles existing debt.

### 2.2 Bypass patterns (narrowed)

Co-occurrence: service alias within the same **Markdown section** *or* document
title/frontmatter `service:` / H1 within **40 lines** of the bypass (fixes
title-vs-body splits).

| Class | Signals | Exclusions |
| --- | --- | --- |
| `browser-automation` | `playwright`, `puppeteer`, `computerUse`, `RecordScreen`, `osascript`, `mcp__claude-in-chrome`, gstack `$B` / `browse`, "open … in Chrome and click" | Jovie QA skills: paths under `.claude/skills/qa/**` and `auth-console-sync/**` when step is **signed-out** / Storybook / `agent:screens` only |
| `vendor-url` | `open https://`, `curl` to `webHosts` | — |
| `paste-in-handoff` | **Outbound only:** `ask Tim to`, `send Tim`, `Tim's mailbox`, `paste into` (vendor UI), `hand off to Tim`, `Lola` + YC/apply context | Inbound: "paste your", "paste from", clipboard import docs (`setup-gbrain`, `load-investors`) |
| `agent-relay` | `CreateAgent` / `SendToAgent` when prompt text explicitly tasks **reading/writing a registered vendor** | **Not** bare `CreateAgent` + incident `github`/`linear` in fleet/swarm orchestration docs |
| `unauthenticated-fetch` | `WebFetch(` + login-gated host from registry | — |

**Unregistered vendors:** URLs matching `webHosts` patterns or known apply/login
hosts without an `active` row → finding class `unverified-service` (discovery
signal; filing uses `serviceId: unverified` until registry updated).

### 2.3 False-positive / false-negative controls

| Control | Mechanism |
| --- | --- |
| Registry gate | `active` row required for service-scoped bypass (not for `unverified-service`) |
| Negation | Skip if **same list item or table row** matches `\b(do not|don't|never|avoid|banned)\b` before bypass verb (not a single 80-char window) |
| Official-path | Downgrade **only** when the **same service** has a matching official pattern in the **same section** (`mcpNamespace`, `GetDynamicTools`, `CallDynamicTool` + namespace, service-specific CLI from row)—a generic `gh ` in the section does **not** excuse a YC browser step |
| Carve-out | Signed-out: `agent:read`, `agent:screens`, `127.0.0.1`, `storybook-static` |
| Waiver | `connector-first:ignore <LINEAR-ID>` on preceding line; expires in 90 days; audited |
| Fixtures | `scripts/agent-context/fixtures/connector-first/` |

### 2.4 Finding record

Schema `jovie.connector-first-finding/v1` (JSONL): `file`, `line`, `service`,
`class`, `match`, `connector`, `fingerprint` (see §5).

---

## 3. Registry

### 3.1 Location

canon/agent-service-connectors.jsonl (line 1 header + one service per line).

**Do not** store `preferredTools` in the static file unless every name is
validated against the live MCP catalog (tool renames break agents). Prefer:
`mcpNamespace` + `notes`; skills call `GetDynamicTools`.

### 3.2 Corrected seed row (Y Combinator)

Live `Y-combinator` MCP tools include `application.read_answers`,
`application.status`, `search.companies`, `search.startup_library`,
`waas_candidate.search_jobs`, `load_skill`, etc.—not `search_entities` (Linear)
or `get_guide` (Roma).

```json
{
  "id": "y-combinator",
  "status": "active",
  "displayName": "Y Combinator",
  "aliases": ["y combinator", "yc", "ycombinator", "apply yc"],
  "connector": {
    "mcpNamespace": "Y-combinator",
    "cli": null
  },
  "webHosts": ["apply.ycombinator.com", "ycombinator.com", "bookface.ycombinator.com"],
  "notes": "Use Y-combinator MCP for apply, company search, WaaS; no browser apply flow.",
  "owner": "agent-platform",
  "lastVerifiedAt": "2026-12-30",
  "verifiedBy": "design-review-mcp-catalog"
}
```

### 3.3 Validation (`validate-service-connectors.mjs`)

- JSONL shape, unique `id`, aliases, MCP or CLI present.
- `mcpNamespace` not in `RETIRED_MCP_NAMES`.
- **MCP catalog check (CI):** export or pin from host MCP manifests (pinned JSON
  snapshot under scripts/agent-context/, regenerated by an **existing** registered
  weekly job—e.g. extend `node-runtime-freshness` or skill-eval lane, not a new
  watcher). Every `mcpNamespace` must exist; optional
  `pinnedTools[]` if present must ⊆ catalog tool names.
- Staleness: `lastVerifiedAt` > **30 days** → validator warning; > **60 days**
  → detector treats row as `investigate` (suppresses bypass warnings, emits
  registry-stale finding).

### 3.4 Who updates rows

| Actor | Action |
| --- | --- |
| Agents / humans | PR to add or bump `lastVerifiedAt`; `active` only with catalog proof |
| Deprecation | `status: deprecated` (keep `id` for fingerprints) |

**Composio vs native:** Registry row may list `composioToolkit` only when native
namespace is absent; `packages/api-client/providers.json` Instant policy still
blocks uncapped Composio Instant—native MCP wins when both exist (resolves §9 Q1).

---

## 4. Enforcement modes (shadow → fail-closed ratchet)

### 4.1 Local (primary)

| Command | Behavior |
| --- | --- |
| `pnpm preflight:changed` | New guard `connector-first` next to `retired-mcp`; **exit 1** when `RUN_MODE=enforce` and findings &gt; 0 |
| `first-attempt-invariants.mjs` | Log metric `connector-first-violation` on first commit of PR (JOV-16988) |

### 4.2 CI (mirror)

Advisory step on PR in `source-validation.yml`: always **exit 0** in shadow,
emit `::warning` + `GITHUB_STEP_SUMMARY` + artifact (same pattern as
`scripts/invariants/marketing-critic/run.mjs`). **Not** a required check until
ratchet arms.

**Do not** add a fake row to `canon/automation-registry.jsonl` for this PR
step—registry entries are scheduled/liveness loops, not Source Validation steps.

### 4.3 Fail-closed ratchet (factory path)

After shadow window (e.g. 2 weeks, precision ≥ 0.90 on fixtures + labeled corpus):

1. Add baseline file connector-first-ratchet.json under scripts/agent-context/
   with `{ "maxFindings": N }` where N is the **current** finding count on `main`
   (may be 0).
2. `connector-first-check.mjs --ratchet`: exit 1 if findings &gt; `maxFindings`.
3. Wire ratchet into `pnpm preflight:changed` and optionally PR Ready once N
   ratchets down to 0.
4. Pay down N only by fixing prose/scripts or waivers with Linear id—same
   pattern as `scripts/anti-slop/prose-ratchet.mjs` (counts only shrink).

---

## 5. Linear filing and convergence (post-merge on `main`)

### 5.1 Split: warn on PR, file on `main`

| Event | Action |
| --- | --- |
| `pull_request` | Annotations + artifact only; **no** `issueCreate` |
| `push` to `main` (or scheduled `main` scan) | Upsert/close remediation issues |

Phantom-issue avoidance: lane workers checking out `main` do not file from PR
event payloads.

### 5.2 Intake contract (`linear-issue-intake.mjs`)

**One open issue per service:**

- `fingerprint`: `connector-first-<serviceId>` (kebab; stable)
- `title`: must **contain** fingerprint, e.g.
  `connector-first-y-combinator — route YC through MCP`
  (`upsertLinearIssueByTitleFingerprint` searches `title contains $fingerprint`)
- `labelKey`: `connector-first-<serviceId>` (**kebab-case only**;
  `isValidRemediationKey` / `^[a-z0-9]+(-[a-z0-9]+)*$/`—not colon chains)
- `priority`: **3 (Normal)**—override default Urgent (`priority = 1`)
- `preserveOpenState`: true on updates

**Evidence:** `attachEvidenceToOpenIssue` appends each call site
(`path:line`, class, excerpt) to the single service issue—no N parallel issues
for N paths.

**Close:** `closeLinearIssueByFingerprint` when post-merge `main` scan has **no**
findings for that `serviceId` (ship in slice 1, not phase 2).

### 5.3 When a warning clears (detector)

1. Bypass text removed or replaced with service-specific official-path language.
2. Valid time-bounded `connector-first:ignore <LINEAR-ID>`.
3. **Not allowed:** importing or mentioning the service-connectors reader,
   a deprecated agent-service-access package name, or registry path without
   removing bypass prose.

---

## 6. Remediation work (no per-service adapter package)

| Layer | Remediation |
| --- | --- |
| Skills / runbooks | Rewrite steps to name MCP namespace + tools from `GetDynamicTools`; link registry row in PR |
| Scripts | Route HTTP through `packages/api-client` wrappers; shell out to documented CLI |
| Registry gap | Add or verify row + catalog snapshot in same PR |

**Dropped:** `packages/agent-service-access/<service>.ts` factory. Host MCP auth
is not visible to Node; `availability()` probes were misleading.

---

## 7. Failure modes and abuse

| Risk | Mitigation |
| --- | --- |
| Noise | Narrow patterns (§2); shadow → ratchet; fixture corpus |
| Mention-to-clear | Removed (§5.3) |
| Merge faster than fix | preflight blocks push; ratchet on `main`; post-merge filing |
| Stale registry | 30/60d TTL; catalog validation |
| Hallucinated tools | No static `preferredTools` without catalog ⊆ check |
| Adapter down | Prose: reconnect MCP; no browser fallback; troubleshooting text exempt if phrased as failure |
| Secrets | No tokens in registry/findings |
| Cost | Native MCP; Composio policy unchanged |
| Ignore abuse | Waiver requires Linear id + expiry |

---

## 8. Success metrics

| Metric | Target |
| --- | --- |
| Fixture precision / recall | ≥ 0.90 / ≥ 0.85 before ratchet arms |
| `first-attempt-invariants` violations | ↓ week over week |
| Ratchet `maxFindings` | → 0 |
| Open `connector-first-*` Linear issues | ≤ active services with debt |
| YC browser/paste in agent docs | 0 on `main` |
| Registry `lastVerifiedAt` | 100% active &lt; 30d |

---

## 9. Implementation slices

### Slice 1 (ship together, ≤ ~500 LOC detector/registry/check wiring)

| Deliverable | Notes |
| --- | --- |
| Compact `AGENTS.md` rule + section hash | After A/B |
| service-connectors reader + jsonl seed + validator + catalog snapshot hook |
| `connector-first-check.mjs` + tests (YC positive, QA negative, fleet CreateAgent negative) |
| `preflight:changed` guard (enforce) |
| `first-attempt-invariants` metric hook |
| PR CI shadow step + `main` post-merge scan → Linear per §5 |
| Ratchet file at current N |

### Slice 2

- Arm ratchet in PR Ready when N=0
- `jovie preflight` ask surfacing
- Broader `apps/web` / worker string scan if needed

---

## 10. Open questions

1. Which **existing** weekly job owns the MCP catalog snapshot regeneration?
2. Exact ratchet calendar owner (ci-owners vs agent-platform) before PR Ready?
3. `unverified-service` findings: auto-file or human triage only?
4. Cross-repo vendored gstack: scan on sync PR only?
5. Lola: alias under `y-combinator` or separate relay target?

---

## 11. Adversarial review resolution ([#30259 comment](https://github.com/JovieInc/Jovie/pull/30259))

| # | Finding | Resolution |
| --- | --- | --- |
| 1 | Linear dedupe / PR filing / urgent / labelKey | §5: `main` only, per `serviceId`, kebab `labelKey`, fingerprint in title, Normal priority, `attachEvidenceToOpenIssue` |
| 2 | Detector FP/FN | §2: narrowed classes, exclusions, scripts scan, per-service official-path, `unverified-service`, no `docs/design/**` |
| 3 | Registry / YC tools / audit fiction | §3: live catalog validation; corrected seed row; 30/60d TTL; existing weekly job |
| 4 | Non-converging warn-only | §4–5: preflight enforce, ratchet, main scan, no mention-clear, close on green `main` |
| 5 | Hollow adapters | §6: registry + `api-client`; drop per-service package |
| 6 | CI-first / AGENTS budget | §1, §4, §9: left-shift; ~220B rule; trim budget; no automation-registry PR row |

---

## 12. Pressure-test checklist

- [ ] `upsertLinearIssueByTitleFingerprint` title contains `connector-first-y-combinator`
- [ ] `labelKey: 'connector-first-y-combinator'` passes `isValidRemediationKey`
- [ ] Office-hours `open https://ycombinator.com/apply` flags; QA Playwright does not
- [ ] Mentioning registry does not clear bypass
- [ ] Catalog rejects `search_entities` on Y-combinator row
- [ ] `AGENTS.md` stays &lt; 6 000 bytes after rule lands
- [ ] preflight fails before CI on seeded bypass fixture

---

## References

- `scripts/lib/linear-issue-intake.mjs` — `remediationKey`, `labelKey`, priority
- `scripts/lib/main-red-records.mjs` — `attachEvidenceToOpenIssue` pattern
- `scripts/preflight-changed.mjs` — guard registration
- `scripts/agent-context/first-attempt-invariants.mjs`
- `scripts/agent-context/retired-mcp-guard.mjs`
- `scripts/invariants/marketing-critic/run.mjs` — shadow CI
- `scripts/anti-slop/prose-ratchet.mjs` — ratchet shape
- `packages/api-client/providers.json`

Pre-flight receipt: f81e4e73f5c2 · JovieInc/ci@70c9c9720df7