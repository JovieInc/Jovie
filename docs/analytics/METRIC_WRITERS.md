# Metric writers

| Metric | Table | Write module | Authorized route |
| --- | --- | --- | --- |
| Daily profile views | `daily_profile_views` | `apps/web/lib/analytics/daily-profile-views.ts` | `POST /api/audience/visit` |
| `traffic.write_claim` (Sentry counter) | none (telemetry) | `apps/web/lib/traffic/write-dedupe.ts` | `POST /api/px`, `POST /api/acquisition` |

A daily profile view comes from a visit that passes the bot, self and IP rate
limits and records a non-bot audience member visit. Click events can arrive
without a visit and never add to this metric.

`write-dedupe.ts` is the sole writer of `traffic.write_claim`. The counter
carries `surface` (`px` or `acquisition`) and `claim` (`claimed`, `duplicate`
or `unavailable`). It measures whether the current window avoids enough
database work to justify the Redis and metrics costs. An `unavailable` claim
means dedupe failed open and did not suppress a write.
