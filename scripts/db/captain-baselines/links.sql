SELECT
  count(*) AS total_unclaimed_links,
  count(*) FILTER (
    WHERE created_at >= (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - interval '7 days'
      AND created_at < date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
  ) AS created_last_7d_utc
FROM smart_links
