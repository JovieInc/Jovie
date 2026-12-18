SELECT
  count(*) AS consented_pixel_page_views_7d_utc,
  count(acquisition_id) AS consented_pixel_page_views_with_journey_7d_utc
FROM pixel_events
WHERE event_type = 'page_view'
  AND consent_given IS TRUE
  AND created_at >= date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '7 days'
  AND created_at < date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
