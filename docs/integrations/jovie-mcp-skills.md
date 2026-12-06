# Jovie connector Skills over MCP

[JOV-14980](https://linear.app/jovie/issue/JOV-14980) maps the existing public-profile share workflow to the official Skills beta.

## Connector and skill ownership

| Surface | Source and role |
| --- | --- |
| Public Jovie connector | [Distribution listing](../../apps/web/lib/agent-distribution/listing.ts) points to `https://jov.ie/api/mcp` and `/developers/agents`. The [HTTP route](../../apps/web/app/api/mcp/route.ts) and [tool registry](../../apps/web/lib/agent-acquisition/api.ts) own the live MCP behavior. |
| Per-artist MCP | [Artist route](../../apps/web/app/api/mcp/[username]/route.ts) binds discovery and access to an artist handle. Use the connector from the listing for this pilot. |
| CLI | [CLI MCP](../../packages/jovie-cli/src/mcp.ts) exposes CLI commands over stdio. [Jovie's canonical skill](../../skills/jovie/SKILL.md) documents those workflows, including sharing a published profile. Use its share guidance as the source for the HTTP tool workflow. |
| Jovie chat and Eve | The [Jovie skill registry](../../apps/web/lib/agents/registry.ts) feeds the product catalog. [Eve's action-boundary skill](../../apps/eve-pilot/agent/skills/jovie-action-boundary.md) governs Eve actions. Each has its own runtime and ownership. |

## First workflow

For an already-published Jovie profile, take the handle from the user and call
`share_profile` with `{ "username": "<handle>" }`. Return the tool's
`profile_url` and `share_text` on success. For `not_public`, report that no
shareable profile was found. The [existing handler](../../apps/web/lib/agent-acquisition/golden-path.server.ts)
checks both visibility and public indexability. Use synthetic public, private,
excluded and missing profiles to exercise those outcomes. The workflow uses
one read-only tool and requires no draft token or new OAuth grant.

## Protocol and verification

Use the [official Skills beta at c040fe2](https://github.com/modelcontextprotocol/ext-skills/blob/c040fe23ec084fbb540390f994a50c8c75e72f7b/specification/beta/skills.mdx)
as the wire contract. It targets MCP `2026-07-28` and advertises
`io.modelcontextprotocol/skills` and Resources via `server/discover`. The
[connector's current protocol](../../apps/web/lib/mcp/protocol.ts) tops out
at `2025-11-25` and uses `initialize`. Preserve that legacy path and its
existing guidance and tool behavior when adding the newer discovery path.

List one Markdown skill via `skills/list` with provenance pointing to the
canonical share guidance. Return matching frontmatter and a complete manifest
with the exact URI, byte length and SHA-256 digest. Resolve only the exact
published URI in `skills/get` and `resources/read`. Honor the base revision’s
request metadata and complete, cacheable result shapes. Keep directory reads
unadvertised and apply the existing origin, feature and rate-limit guards.
In a compatible local host, check legacy behavior, discover the manifest,
read the skill on demand, verify frontmatter and content, run the workflow,
and exercise denied origins and foreign URIs. Treat Claude host and plan
eligibility as a separate runtime check, and record it only when an
authorized test account is available.

## Consuming vendor skills

Treat inbound vendor skills as a separate use case. Require an explicitly
allowed origin and bind approval to the configured server identity, skill URI,
and reviewed resource manifest. Verify the version, frontmatter, size and
digest before use, and require renewed approval when the manifest changes.
Keep reads scoped to that server and the reviewed manifest. Reject executable
content and permission requests, and use only tools and data authorized for the
original task. Leave inbound loading disabled until these controls are
implemented and verified.
