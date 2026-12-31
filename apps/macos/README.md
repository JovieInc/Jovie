# apps/macos

Native Mac surfaces, SwiftUI by default (`MenuMonitor/`), offline meeting notes (`MeetingNotes/`, JOV-18501), plus the `@jovie/media-ingest` CLI (`media-ingest/`). See `AGENTS.md`.

- Owner: gem-ci-repair
- Placement: `monorepo-deploy-unit` (Native Mac surfaces (SwiftUI MenuMonitor) and the media-ingest CLI; its own Swift build and release, sharing this repo's CI.)
- Events: the user launching or using the installed app
- Tests: `pnpm --filter @jovie/media-ingest test (TypeScript); swift test --package-path apps/macos/MenuMonitor (Swift)`
