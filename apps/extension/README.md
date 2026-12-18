# Jovie Chrome extension

- `pnpm --filter @jovie/extension build` typechecks, bundles and checks `dist/`. Load that directory as an unpacked extension, not `src/`.
- `pnpm --filter @jovie/extension dev` builds and watches scripts and static assets. Reload the unpacked extension in Chrome after a rebuild.
- `pnpm --filter @jovie/extension test` runs the artifact contract and unit suite. `pnpm --filter @jovie/extension lint` checks source and build scripts.
- `pnpm --filter @jovie/extension test:smoke` rebuilds and loads the unpacked artifact in a temporary headless Chrome profile. Install a recent Google Chrome with `Extensions.loadUnpacked` support, or set `CHROME_EXECUTABLE_PATH` to its binary. The test serves its own AWAL page and signed-out API response; no live credentials or services are needed.

The build reuses the repository's `tsx`-pinned esbuild. Chrome runs the
background worker and side panel as modules, but manifest-declared content
scripts run as classic scripts, so the build emits the content entry as an IIFE.
