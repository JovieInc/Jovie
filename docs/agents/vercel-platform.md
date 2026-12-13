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
| Firewall rules and managed rulesets | Vercel MCP `get_firewall_config` (project `prj_HPZm5iGtARQ2qef6g2xtjgFIGDVY`, team `team_bpNDbti6srVLYPKdmQLu4UgT`), or `vercel firewall status` |
| Who changed the firewall and when | Vercel MCP `list_user_events` (types `firewall-config-promoted`, `firewall-*`) |
| Deployment Protection and bypass | Vercel MCP `get_project` (`ssoProtection`, `passwordProtection`, `protectionBypass`) |
| Paused project or spend cap | Vercel MCP `get_project` (`paused`), `list_user_events` |
| Active attack mode | Vercel MCP `get_active_attack_status` |

Then classify the response. In code, use
`classifyVercelEdgeResponse` from `apps/web/lib/canaries/vercel-edge.ts`.

## 2. Symptom to cause

| You see | Cause | Next step |
| --- | --- | --- |
| HTTP 429 (or 403) with `x-vercel-mitigated: challenge`, `x-vercel-challenge-token`, or a page titled "Vercel Security Checkpoint" / "Failed to verify your browser (Code 11/21)" | Firewall challenge: managed `bot_protection`, a custom challenge rule, or Attack Mode | Not an app outage. Do not retry, rebuild or harden around it. Name it on the root-cause issue. Letting our probes through is a firewall change: see section 3 |
| `x-vercel-mitigated: deny` | A firewall deny rule matched | Read the rule in `get_firewall_config` |
| HTTP 401 page "Authentication Required" or a `vercel.com/sso-api` redirect | Deployment Protection | Use Protection Bypass for Automation (`x-vercel-protection-bypass`); never weaken protection |
| HTTP 429 with `retry-after` and a JSON body | App or upstream rate limiter | App code path |
| 402 / "project paused" / every deploy blocked | Spend cap or paused project | `get_project`; raising a budget is Tim's |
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
