# Ovie local meeting notes — dogfood (JOV-18501)

## How Tim runs it today (core slice)

1. On a Mac with Xcode / Swift 5.10+, from the Jovie repo root:

   ```bash
   swift test --package-path apps/macos/MeetingNotes --enable-code-coverage
   ```

2. This exercises the offline pipeline: dual-channel alignment, diarized **Me** / **Remote** labels, SQLite persistence, and Markdown + HTML output. No network calls are made during capture, transcribe, or summarize in tests.

3. **Not in this slice yet:** menu-bar or in-call UI, Core Audio process taps, FluidAudio live transcription, or Apple Foundation Models summaries. Those wire on top of `MeetingNotesCore` without changing the storage and formatter contracts.

## Replacing Granola

- Keep Granola closed for dogfood runs; notes land in the local SQLite file created by tests or a future app shell.
- Publish to the Ovie Library remains a separate issue; this package only produces Markdown/HTML artifacts.

## Cost

- Removes Granola subscription and cloud transcription spend for founder meeting notes once the Mac capture shell ships; inference runs on-device with one-time model downloads (explicit consent), per JOV-18501.