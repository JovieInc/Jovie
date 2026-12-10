# Metric writers

| Metric | Table | Write module | Authorized route |
| --- | --- | --- | --- |
| Daily profile views | `daily_profile_views` | `apps/web/lib/analytics/daily-profile-views.ts` | `POST /api/audience/visit` |
| `traffic.write_claim` (Sentry counter) | none (telemetry) | `apps/web/lib/traffic/write-dedupe.ts` | `POST /api/px`, `POST /api/acquisition` |

A daily profile view comes from a visit that passes the bot, self and IP rate
limits and records a non-bot audience member visit. Click events can arrive
without a visit and never add to this metric.

`traffic.write_claim` is the only writer of that counter and carries the
`surface` (`px` or `acquisition`) and the `claim` (`claimed`, `duplicate` or
`unavailable`). It exists to size the dedupe window from measured duplicates
rather than a guess; a rising `unavailable` share means the dedupe is failing
open and the window is not being applied.
