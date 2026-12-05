# YouTube library classification evaluation (JOV-6424)

## Corrected deterministic baseline

Content type describes the subject or treatment, such as a live performance or
lyric video. Shorts is a presentation format that can overlap those types.
[YouTube's Shorts rules](https://support.google.com/youtube/answer/15424877?hl=en)
use upload date, square or vertical aspect ratio, and duration, with separate
cutover dates for standard and Official Artist Channels. The
[Data API video resource](https://developers.google.com/youtube/v3/docs/videos)
exposes duration in content details and aspect ratio in owner-only file details.
The library's classifier receives title, description, and duration. A short
duration or a creator-supplied hashtag cannot establish the format from that
input.

[YouTube defines an Art Track](https://support.google.com/youtube/answer/6007071?hl=en)
as an automatically generated combination of a sound recording and album art.
Distributor boilerplate is insufficient evidence for a music video. Title cues
still support the existing content types, and unmatched inputs map to the
existing `other` value. Classification uses text cues only. A separate verified
format signal and an Art Track representation are taxonomy prerequisites for
persisting those distinctions. The legacy `short` enum value still represents
historical rows.

Sync computes classification for new or unclassified rows. The existing upsert
preserves stored labels, rationale, and confidence on classified rows, and
release linking uses their stored content type. No backfill is part of this
baseline correction. A later reclassification would need versioned, reversible
writes and explicit provenance for any manual corrections before it could
operate on stored rows.

## Jev disposition

**Blocked.** The [release-task pilot](jev-release-task-classification.md#current-disposition)
records an inconclusive disposition with zero executed comparisons. Positive
pilot evidence and separate YouTube workload admission are required before an
executed comparison. The classifier tests are deterministic regressions.
Held-out model quality, manual correction load, unknown rate for the compared
workloads, p50/p95 ingestion latency, and attributable inference and fallback
cost remain unmeasured.

Ship now with the corrected baseline. Re-evaluate when the pilot has positive
evidence and the YouTube workload is admitted. Then compare bounded
ambiguous-text decisions with an explicit abstention against the corrected
baseline using the existing Jev Gateway evaluator seam. A separately admitted
canary with rollback is required before activation.
