# Jovie plugin for Claude

Make a free smart link from an ISRC, UPC, or music URL in Claude. You can
also create a Jovie profile from a Spotify artist URL, look up public creator
and artist data, and resolve music links across providers. No account or API
key is needed.

## Example prompts

- Make a free smart link from ISRC USSM19922508.
- Create a Jovie profile from this Spotify artist URL.
- Look up public creator data for this YouTube channel URL.

Install it in Claude Code (2.1.275 or later) from this repository's
marketplace:

```sh
/plugin install jovie --marketplace JovieInc/Jovie
```

On older versions, add the marketplace first, then install:

```sh
/plugin marketplace add JovieInc/Jovie
/plugin install jovie@jovie
```

To try it from a checkout of this repository:

```sh
claude --plugin-dir packages/jovie-cli/claude-plugin
```

The plugin starts two MCP servers. `jovie` runs the public `@jovie/cli` server
(`npx -y @jovie/cli mcp`), which needs Node.js 24.22.3 or later, for smart links,
profiles, and creator lookups. `jovie-music` connects to the hosted music server at
`https://jov.ie/api/music/mcp` for music search and link resolution.

The skill in `skills/jovie/SKILL.md` is the one `@jovie/cli` prints with
`jovie skill`. Edit `packages/jovie-cli/src/skill.ts`, build the CLI, then run
`node packages/jovie-cli/dist/cli.js skill > packages/jovie-cli/claude-plugin/skills/jovie/SKILL.md`.
A test in `packages/jovie-cli` fails while the two differ.

This directory is licensed under [Apache-2.0](../LICENSE), as is `@jovie/cli`.
