---
paths: ["apps/web/**", "packages/**", "**/vercel.json", "**/next.config.*", ".github/scripts/check-vercel-function-size.*"]
---

# Serverless bundle discipline (Vercel / Next.js)

Jovie ships on Vercel with a **250 MB uncompressed per-function** ceiling. Oversize bundles often pass PR CI and only fail production promotion as `readyState: ERROR` (JOV-7973). Treat every API route, server action surface, and `app/api/**` handler as a serverless function budget.

## Pre-generation (agents)

Before adding or editing code that can land in a serverless trace:

1. **No runtime binaries in the app graph** unless the route is explicitly excluded from the default bundle (isolated route with tracing excludes, or a Worker/DO boundary). FFmpeg, native encoders, large CLI tools, and vendored `dist/` binaries belong outside trace-included paths.
2. **No raw `process.cwd()` for asset paths** in server code. Use `resolveAppPath` / `apps/web/lib/filesystem-paths.ts` so paths resolve from the app root and static analysis can see what is pulled into traces.
3. **Declare tracing** in `next.config.js`: `outputFileTracingIncludes` / `outputFileTracingExcludes` for every intentional binary or heavy dependency. If you add a new heavy import, update excludes in the same PR and extend `apps/web/tests/unit/ci/vercel-config.test.ts`.
4. **Prefer dynamic `import()`** for rare, heavy code paths so default routes do not inherit the full module graph.
5. After structural changes, run `node --test .github/scripts/check-vercel-function-size.test.mjs` and ensure `check-vercel-function-size` workflow (or local `vercel build` + `check-vercel-function-size.mjs --require`) would pass.

## Review bar

- A “small” feature that adds tens of MB to a hot route is a release blocker.
- Widening `outputFileTracingRoot` or copying monorepo roots into every function needs an eng review and size proof.
- Required check `check-vercel-function-size` must stay enabled in branch protection; do not weaken or bypass it.

See also: `apps/web/instrumentation.ts` (stamp route isolation), `check-vercel-function-size` workflow, `hermetic-ci.md`.