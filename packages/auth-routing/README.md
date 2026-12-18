# packages/auth-routing

Auth routing shared by web and native sign-in: it builds and validates the iOS and macOS hand-back URLs after Better Auth completes.

- Owner: symphony-release
- Placement: `monorepo-package` (Native auth hand-back URL builders shared by apps/web, iOS and macOS sign-in; a library, no runtime.)
- Events: none of its own; it runs inside the units that import it
- Tests: `pnpm --filter @jovie/auth-routing test`
