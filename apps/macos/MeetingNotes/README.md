# MeetingNotes (native Ovie)

Bot-free, local meeting notes for Mac — [JOV-18501](https://linear.app/jovie/issue/JOV-18501).
Replaces Granola with on-device capture, transcription, and summaries (zero network by default).

The web Ovie boundary remains `apps/ovie`; native capture and the processing pipeline live here under `apps/macos/MeetingNotes`.

## Build and test

```bash
swift test --package-path apps/macos/MeetingNotes --enable-code-coverage
swift build --package-path apps/macos/MeetingNotes
```

From repo root: `pnpm run macos:meeting-notes:test`.

## Scope in this package

- **MeetingNotesCore** — dual-channel mixer (Me / Remote), diarized transcript formatting, SQLite persistence, Markdown + HTML summary rendering, and an offline pipeline with network isolation guards for tests.
- **Next slices** (issue backlog, not blocking core tests): Core Audio process taps, AVAudioEngine mic capture, FluidAudio / Parakeet transcription, Apple Foundation Models summaries, and Library publish hooks.

Dogfood: [`docs/macos/meeting-notes-dogfood.md`](../../../docs/macos/meeting-notes-dogfood.md).