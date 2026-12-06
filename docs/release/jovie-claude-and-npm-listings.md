# Publish Jovie in Claude and on npm

Start from current `main` after [the plugin and alias implementation](https://github.com/JovieInc/Jovie/pull/27141) has merged. Use the Jovie Claude and npm accounts. The approved listing copy and example prompts are in [JOV-16128](https://linear.app/jovie/issue/JOV-16128).

## Claude plugin

1. Run `claude --plugin-dir packages/jovie-cli/claude-plugin` and verify both servers connect. Use a public artist lookup to smoke-test the plugin.
2. In [Claude directory management](https://claude.ai/directory/manage), choose **Submit new → Plugin**. Enter **Jovie** and select the [plugin in JovieInc/Jovie](../../packages/jovie-cli/claude-plugin).
3. Use the approved plugin copy and upload the [1024 × 1024 iOS app icon](../../apps/ios/Jovie/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024@1x.png). Record the status on JOV-16128 once it shows **Submitted** or later.

## Claude music connector

1. In [Claude Connectors](https://claude.ai/customize/connectors), add `https://jov.ie/api/music/mcp` by URL with no authentication. Ask Claude to find Daft Punk’s Spotify and Apple Music links and verify that the result includes source URLs.
2. In directory management, choose **Submit new → MCP connector**. Use the same URL and verify that the public name is exactly **Jovie** before submitting. If Claude rejects the name, record the exact conflict on JOV-16128.
3. Use the approved music-focused copy. The connector exposes only the read-only `search`, `fetch`, and `resolve` tools. Record its status on JOV-16128 once it shows **Submitted** or later.

## npm alias names

Verify that `npm whoami` reports the Jovie account and that `npm view @jovie/cli@26.11.6 version` returns `26.11.6`. Check each name with `npm view <name> version maintainers --json` before publishing. For an existing alias, verify the owner and exact version. Skip it if both are correct and stop on a conflict. An explicit registry 404 means the package is absent. Resolve any other registry error before proceeding.

Run the following from the repository root for each missing name, replacing the example with `jovie-cli` or `jovie-mcp` for the other aliases.

```sh
(cd packages/jovie-cli/npm-aliases/jovie && npm publish --access public)
```

On npmjs.com, configure the trusted publisher for each alias as GitHub Actions, repository `JovieInc/Jovie`, workflow [`npm-publish.yml`](../../.github/workflows/npm-publish.yml), matching `@jovie/cli`. Verify and record the version and owners from the public registry on JOV-16128.

```sh
for name in jovie jovie-cli jovie-mcp; do
  npm view "$name" version maintainers --json || exit 1
done
```

Each alias should report version `26.11.6` under the Jovie account.
