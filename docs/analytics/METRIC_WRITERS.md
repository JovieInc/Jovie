# Metric writers

| Metric | Table | Write module | Authorized route |
| --- | --- | --- | --- |
| Daily profile views | `daily_profile_views` | `apps/web/lib/analytics/daily-profile-views.ts` | `POST /api/audience/visit` |

A daily profile view comes from a visit that passes the bot, self and IP rate
limits and records a non-bot audience member visit. Click events can arrive
without a visit and never add to this metric.
