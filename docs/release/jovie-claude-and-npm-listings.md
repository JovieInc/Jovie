# Publish Jovie in Claude and on npm

Start from current `main` after [the plugin and alias implementation](https://github.com/JovieInc/Jovie/pull/27141) has merged. Use the Jovie Claude and npm accounts. The approved listing copy and example prompts are in [JOV-16128](https://linear.app/jovie/issue/JOV-16128).

## Smart link demo

Both cuts are under 20 seconds, silent, and record a real `pnpm exec tsx src/cli.ts link USRC17607839` against production (same output as `npx -y @jovie/cli link USRC17607839`), then open the printed short URL in Chromium. The landing page shows the resolved track title, not the raw ISRC.

- [16:9 cut](../../apps/web/public/cli/jovie-link-demo-16x9.mp4)
- [1:1 cut](../../apps/web/public/cli/jovie-link-demo-1x1.mp4)
- [VHS tape](../../apps/web/assets/cli/record-jovie-link-demo.tape) for the terminal half

## Directory icon

Reuse the [1024 × 1024 Jovie app icon](../../apps/web/public/brand/app-icons/jovie-app-icon-1024.png) for CLI directories that request a square icon. It is the existing Jovie mark on black, exported as an opaque PNG. The web export is byte-for-byte identical to the [iOS App Store icon](../../apps/ios/Jovie/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024@1x.png).

From the repository root, with ImageMagick installed:

```sh
icon=apps/web/public/brand/app-icons/jovie-app-icon-1024.png
test "$(identify -format '%m %wx%h %[opaque]' "$icon")" = 'PNG 1024x1024 True' &&
  cmp "$icon" apps/ios/Jovie/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024@1x.png
```

## Claude plugin

1. Run `claude --plugin-dir packages/jovie-cli/claude-plugin` and verify both servers connect. Use a public artist lookup to smoke-test the plugin.
2. In [Claude directory management](https://claude.ai/directory/manage), choose **Submit new → Plugin**. Enter **Jovie** and select the [plugin in JovieInc/Jovie](../../packages/jovie-cli/claude-plugin).
3. Use the approved plugin copy and upload the [1024 × 1024 directory icon](#directory-icon). Record the status on JOV-16128 once it shows **Submitted** or later.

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
