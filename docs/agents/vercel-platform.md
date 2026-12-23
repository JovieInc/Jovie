# Vercel platform: read live state first

Load this when a probe, canary, CI job, agent fetch or browser gets an
unexpected status from a Jovie host (`jov.ie`, `staging.jov.ie`, a preview
URL), or before changing anything on the Vercel project. Root-cause issue:
[JOV-17313](https://linear.app/jovie/issue/JOV-17313).

## 1. Read live platform state before touching code

A status from the Vercel edge is a config fact, not an app bug. Spend one
read on live state before any code, retry or workaround:

| Read | How |
| --- | --- |
| Firewall rules and managed rulesets | `node scripts/vercel-settings-read.mjs firewall` |
| Who changed the firewall and when | `node scripts/vercel-settings-read.mjs events` |
| Deployment Protection and bypass | `node scripts/vercel-settings-read.mjs protection` |
| Paused project or spend cap | `node scripts/vercel-settings-read.mjs protection` (`paused`) |
| Active attack mode | Vercel MCP `get_active_attack_status` |

These read Jovie's project. For Summer's, add `summer`, for example
`node scripts/vercel-settings-read.mjs firewall summer`. The script accepts no
other project.

The script needs a signed-in Vercel CLI or `VERCEL_TOKEN`. It shows rule names,
order, state, actions, condition types, and host and path values, and prints
`[hidden]` for header, cookie, query and any value it does not know is safe.

Do not read these settings any other way, for either project.
`get_firewall_config`, `get_project` and `list_user_events` on the Vercel MCP,
and `vercel firewall` and `vercel api` on the CLI, can return rule values, and
`get_project` returns bypass secrets as the keys of `protectionBypass`.
Filtering an MCP result inside an agent program is not enough, because the tool
result is recorded before the filter runs. Without CLI access, classify from the
response headers (section 2) and ask someone with access to run the script.

Then classify the response. In code, use
`classifyVercelEdgeResponse` from `apps/web/lib/canaries/vercel-edge.ts`.

## 2. Symptom to cause

| You see | Cause | Next step |
| --- | --- | --- |
| HTTP 429 (or 403) with `x-vercel-mitigated: challenge`, `x-vercel-challenge-token`, or a page titled "Vercel Security Checkpoint" / "Failed to verify your browser (Code 11/21)" | Firewall challenge: managed `bot_protection`, a custom challenge rule, or Attack Mode | Not an app outage. Do not retry, rebuild or harden around it. Name it on the root-cause issue. Letting our probes through is a firewall change: see section 3 |
| `x-vercel-mitigated: deny` | A firewall deny rule matched | Read the rule with `node scripts/vercel-settings-read.mjs firewall` |
| HTTP 401 page "Authentication Required" or a `vercel.com/sso-api` redirect | Deployment Protection | Use Protection Bypass for Automation (`x-vercel-protection-bypass`); never weaken protection |
| HTTP 429 with `retry-after` and a JSON body | App or upstream rate limiter | App code path |
| 402 / "project paused" / every deploy blocked | Spend cap or paused project | `node scripts/vercel-settings-read.mjs protection`; raising a budget is Tim's |
| 404 `DEPLOYMENT_NOT_FOUND` | Wrong alias or deleted deployment | `list_deployments`, `list_aliases` |

## 3. Changes stay controlled

- Firewall, protection and bypass changes on the production project are
  Tim's to approve. Agents read, classify, and write the exact change for him.
  Staging bypass follows its own task.
- Every firewall change names what it will challenge or block and proves the
  probes still pass on a preview first (see JOV-16900). A change that turns a
  managed rule to challenge without our probe allowlist breaks Golden Path,
  canaries and webhooks.
- One root-cause issue per platform cause. Link symptom issues to it; do not
  file a new P0 per probe.

## 4. Where the docs are

Docs were not the gap in Dec 11; routing was. Use live docs, not a copy:

- Any Vercel docs page as Markdown: append `.md` to the URL, e.g.
  `https://vercel.com/docs/vercel-firewall.md`. Index: `https://vercel.com/llms.txt`.
- Search: Vercel MCP `search_vercel_documentation`, or
  `npx vercel@latest docs search "<query>"` (no login).
- Firewall specifics: `vercel:vercel-firewall` skill where installed.
- Next.js: bundled at `node_modules/next/dist/docs/` for the installed
  version (see `docs/agent-context/LIBRARY_DOCS.md`).
