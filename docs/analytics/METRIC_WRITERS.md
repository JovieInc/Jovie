# Metric writers

| Metric | Table | Write module | Authorized route |
| --- | --- | --- | --- |
| Link arrivals (legacy `smart_links.click_count`) | `smart_links` | `apps/web/lib/smart-link-mvp/store.ts` | `GET /l/[code]` |
| Link views (`smart_link_viewed`) | `server_analytics_events` | `apps/web/lib/server-analytics.ts` | `GET /l/[code]` |
| Service taps (`smart_link_destination_clicked`) | `server_analytics_events` | `apps/web/lib/server-analytics.ts` | `POST /api/track` |
| Member profile visits | `audience_members.visits` | `apps/web/lib/audience/profile-arrival.ts` (`profileVisitWrite`) | `POST /api/audience/visit` |
| Daily profile views | `daily_profile_views` | `apps/web/lib/analytics/daily-profile-views.ts` | `POST /api/audience/visit` |
| Artist setup screen counts (`funnel_step`) | `server_analytics_events` | `apps/web/lib/analytics/signup-funnel.server.ts` via `trackSetupOnce` in `signup-funnel-client.ts` | `POST /api/journey/step` |
| `traffic.write_claim` (Sentry counter) | none (telemetry) | `apps/web/lib/traffic/write-dedupe.ts` | `POST /api/px`, `POST /api/acquisition` |

A source-code redirect records a scan. The destination profile sends the
arrival ID. The visit transaction uses the profile's `profile_visited` action
as the receipt for that ID, so a retry changes neither counter. An action
alone provides no measurement of profile visits.

A daily profile view comes from a visit that passes the bot, self and IP rate
limits and records a non-bot audience member visit. Click events can arrive
without a visit and never add to this metric.

`write-dedupe.ts` is the sole writer of `traffic.write_claim`. The counter
carries `surface` (`px` or `acquisition`) and `claim` (`claimed`, `duplicate`
or `unavailable`). It measures whether the current window avoids enough
database work to justify the Redis and metrics costs. An `unavailable` claim
means dedupe failed open and did not suppress a write.

For a link code, divide views with a service tap by all admitted views.
Join the tap’s `properties.eventId` to the view’s `id`. Each service counts
once per view. Count distinct views across services for the overall rate.
The legacy arrival counter includes historical views and cannot measure taps.
