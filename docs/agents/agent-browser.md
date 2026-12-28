# Signed-out browser checks

Gem blocks loopback. For a one-shot read there, pipe a self-contained synthetic
page to `pnpm -s agent:read text - < fixture.html` (also `markdown` or `screenshot`).
Run the port-based examples below on GitHub-hosted Linux, not Gem. Prepare an
empty local image there with `tar -cf - --files-from /dev/null | docker import - jovie-browser-empty:local`.
The sandbox uses the runner's libraries, no external image and no Docker network.

Use a dedicated local server with synthetic data only. Never point these commands
at a credentialed app, production proxy, or a server with private data. Do not
use Doppler. Install from the frozen lock with scripts off. Blood Browser 0.1.10
runs on Gem or GitHub-hosted Linux with an isolated filesystem, empty home, and a network namespace
bridged to the selected local port. Missing sandbox or binary means Chromium.

```sh
pnpm -s agent:read text http://127.0.0.1:6006/
pnpm -s agent:read markdown http://127.0.0.1:6006/
pnpm -s agent:read screenshot http://127.0.0.1:6006/ > /tmp/story.png
```

Use the actual story iframe URL for component reads. Failed, empty or timed-out
reads retry in Chromium. Markdown fallback preserves headings, links and list
items. Use Chromium directly for final design captures.

Before pushing, build Storybook with `JOVIE_STORYBOOK_MANUAL_AXE=1` at **build**
time and serve the static directory on loopback. From `apps/web`:

```sh
JOVIE_STORYBOOK_MANUAL_AXE=1 pnpm exec storybook build --quiet
python3 -m http.server 6006 --bind 127.0.0.1 --directory storybook-static
```

From the repo root, run `pnpm agent:screens` for all files, or pass filenames,
e.g. `pnpm agent:screens storybook-input.spec.ts storybook-elevation.spec.ts`.
Set `STORYBOOK_BASE_URL` for a different loopback port. Prefer changed files:
the full trial took 17 minutes. 52 files try Blood first. A failed or missing
result retries the whole file in Chromium. The other 23 and new files go
straight to Chromium, including `scoped-theme` because Blood missed four
Chromium failures in the [hosted trial](https://github.com/JovieInc/Jovie/actions/runs/52202890750). Only this advisory
command preloads the CDP adapter: Playwright's `connectOptions` expects its own
protocol, not CDP. No required check or snapshot baseline changes.

Post the stderr summary (milliseconds, switches and reasons), use case and
outcome to [JOV-10090](https://linear.app/jovie/issue/JOV-10090). Count real
uses separately for each command; review after 14 days and revert any lane
without 20 real runs. Do not post page content, credentials or private URLs.
