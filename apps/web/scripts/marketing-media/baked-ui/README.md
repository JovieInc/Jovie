# Baked Jovie UI

Bake the founder demo's chat panel from a local production build. Use
the Playwright Chromium from the lockfile, Blender 4.3.2 in CPU mode, and
FFmpeg with libx264. Serve the standalone build on loopback using the same
local fixture opt-in as the Product Screenshots workflow.

```sh
HOSTNAME=127.0.0.1 PORT=3100 E2E_USE_TEST_AUTH_BYPASS=1 node apps/web/.next/standalone/apps/web/server.js
```

```sh
pnpm --filter @jovie/web exec playwright install chromium
pnpm --filter @jovie/web shots:bake-ui --base-url http://localhost:3100 --out-dir /tmp/jovie-floating-panel
```

Use a fresh output directory with an existing parent. The command publishes
the bundle once both encodes succeed. For quick lighting and framing passes,
add `--still-only`.

- `floating-panel.webp` is 1920 × 800 for display at 960 × 400.
- `floating-panel.mp4` is 960 × 400 at 24 fps for 5 seconds. The loop samples
  the full motion cycle without duplicating the closing frame.
- `source.png` is the isolated 2× Playwright capture from the approval scene.
  `capture.json` records the browser version, DOM selector, dimensions and
  source SHA-256.
- `stage-events.ndjson` and `stage-timings.json` record local capture, render
  and encode timings. The CLI also emits event rows on failed attempts.

Compare media hashes from two runs using the same production build, browser,
fonts, Blender CPU platform and encoder versions. Timing receipts and render
attempt IDs vary by run. The output bundle is a review candidate for the
[JOV-16603 media quality gate](https://linear.app/jovie/issue/JOV-16603).
