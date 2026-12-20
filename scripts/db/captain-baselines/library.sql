SELECT
  count(*) AS stored_versions,
  count(*) FILTER (
    WHERE v.storage_url <> '' AND s.work_id <> ''
  ) AS versions_with_url_and_work_ref,
  count(*) FILTER (
    WHERE v.created_at >= (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - interval '168 hours'
      AND v.created_at < date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
  ) AS stored_versions_last_7d_utc,
  count(*) FILTER (
    WHERE v.created_at >= (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - interval '168 hours'
      AND v.created_at < date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
      AND v.storage_url <> '' AND s.work_id <> ''
  ) AS versions_with_url_and_work_ref_last_7d_utc
FROM asset_versions AS v
LEFT JOIN version_stacks AS s
  ON s.creator_profile_id = v.creator_profile_id AND s.id = v.stack_id
