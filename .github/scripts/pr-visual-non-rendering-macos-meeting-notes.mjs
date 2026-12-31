// MeetingNotes is an offline Swift SPM library (dual-channel pipeline, SQLite store).
// It emits Markdown/HTML strings only; there is no SwiftUI screen or XCTest PR-visual
// target. Mac proof lives in macos-ci swift test, not PR visual capture.
export const MEETING_NOTES_LIBRARY_FILES = [
  'apps/macos/MeetingNotes/.gitignore',
  'apps/macos/MeetingNotes/Package.swift',
  'apps/macos/MeetingNotes/README.md',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/DiarizedTranscriptFormatter.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/DualChannelMixer.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/EnergyGateTranscriber.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/LocalSummarizer.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/MeetingNotesPipeline.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/MeetingNotesSQLiteStore.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/MeetingSummaryRenderer.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/NetworkIsolation.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/Speaker.swift',
  'apps/macos/MeetingNotes/Sources/MeetingNotesCore/TranscriptTypes.swift',
  'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/DiarizedTranscriptFormatterTests.swift',
  'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/DualChannelMixerTests.swift',
  'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/MeetingNotesFixtureTests.swift',
  'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/MeetingNotesSQLiteStoreTests.swift',
  'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/NetworkIsolationTests.swift',
  'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/TestAudioFactory.swift',
];
