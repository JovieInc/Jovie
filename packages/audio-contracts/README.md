# packages/audio-contracts

Audio contracts shared by web and native players: format ids, analysis, beat grids, performance and playback units.

- Owner: symphony-release
- Placement: `monorepo-package` (Audio format, analysis, beat-grid and playback contracts shared by web and native players; a library, no runtime.)
- Events: none of its own; it runs inside the units that import it
- Tests: `pnpm --filter @jovie/audio-contracts test`
