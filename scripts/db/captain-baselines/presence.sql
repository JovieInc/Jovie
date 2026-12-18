SELECT
  count(DISTINCT q.creator_profile_id) AS enabled_serp_artists,
  count(DISTINCT q.creator_profile_id) FILTER (
    WHERE result.position BETWEEN 1 AND 10
  ) AS artists_with_serp_results_168h,
  count(DISTINCT q.creator_profile_id) FILTER (
    WHERE result.position BETWEEN 1 AND 3
      AND surface.is_official
      AND surface.qualification_status = 'qualified'
      AND surface.retired_at IS NULL
      AND surface.normalized_url = result.normalized_url
      AND (
        (surface.kind = 'jovie' AND result.classification = 'owned')
        OR (surface.kind = 'website' AND result.classification = 'aligned')
      )
  ) AS artists_with_official_url_in_serp_top_3_168h
FROM profile_search_queries q
JOIN creator_profiles artist ON artist.id = q.creator_profile_id
LEFT JOIN profile_search_runs r
  ON r.query_id = q.id
  AND r.provider = q.provider
  AND q.query_text = trim(artist.display_name)
  AND q.query_text <> ''
  AND r.state = 'succeeded'
  AND r.comparable
  AND r.fetched_at >= CURRENT_TIMESTAMP - interval '168 hours'
  AND r.fetched_at < CURRENT_TIMESTAMP
LEFT JOIN profile_search_results result ON result.run_id = r.id
LEFT JOIN profile_surfaces surface
  ON surface.id = result.surface_id
  AND surface.creator_profile_id = q.creator_profile_id
WHERE q.enabled
  AND q.provider = 'google_serpapi'
  AND artist.creator_type = 'artist'
