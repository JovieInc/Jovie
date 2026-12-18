# packages/release-channel-contracts

The canonical release-channel contract (JOV-7535): `stable`, `beta` and `nightly`, shared by web, macOS and iOS. Platform mechanics map onto these channels. Canon: `canon/RELEASE_CHANNELS.md`.

- Owner: symphony-release
- Placement: `monorepo-package` (The canonical release-channel contract (stable, beta, nightly) shared by web, macOS and iOS; a library, no runtime.)
- Events: none of its own; it runs inside the units that import it
- Tests: `pnpm --filter @jovie/release-channel-contracts test`
