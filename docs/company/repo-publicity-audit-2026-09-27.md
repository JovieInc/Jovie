# Repo publicity audit — JOV-6693 (2026-09-27)

Per the repo-publicity policy (source code is open by default; secrets, investor
material, plans/roadmaps, Eve workflows, proprietary skill files, and
competitor-sensitive text stay private), each `JovieInc` repository was audited
by full git-tree enumeration plus targeted content reads.

## Flipped to public (clean audit)

| Repo | Audit result |
| --- | --- |
| Jovie | Already public — Tim explicit |
| LogYourBody | Already public |
| symphony | Already public (fork of openai/symphony) |
| ci | Already public |
| ovie | Archived read-only Swift menu-bar launcher; README/DESIGN/LEDGER reviewed — no secrets, only published ship-ledger contract |
| gbrain | Empty placeholder (only `.gitignore`) |

## Private repositories

Repositories containing confidential material stayed private. Keep the inventory,
incident details and access decisions in the restricted operations workspace.

## GitHub Actions spending limit

Not settable via API: org billing endpoints (`/orgs/{org}/settings/billing/actions`,
`/orgs/{org}/billing/usage`) return 404/410 for OAuth tokens — the Actions
spending limit is a web-console-only setting. **Manual step required:**
set it to $0 at https://github.com/organizations/JovieInc/settings/billing —
this instantly caps paid private-repo minutes; public-repo CI stays free.
Billed-minutes figure is likewise not readable via API; read it from the same
billing page.

Private repositories with active workflows can incur charges until the spending
limit takes effect.

## Follow-up

The October 28 review moved fundraising and strategy materials into private
storage. Check historical revisions separately when reviewing public access.
