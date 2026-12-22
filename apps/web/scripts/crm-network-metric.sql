SELECT
  count(*) AS total_contacts,
  count(DISTINCT CASE WHEN position('@' IN lower(btrim(email_normalized))) > 0 THEN 'email:' || lower(btrim(email_normalized)) WHEN nullif(regexp_replace(regexp_replace(lower(btrim(primary_handle)), '^@+', ''), '/+$', ''), '') IS NOT NULL THEN 'handle:' || regexp_replace(regexp_replace(lower(btrim(primary_handle)), '^@+', ''), '/+$', '') ELSE dedupe_key END) AS distinct_people,
  count(*) FILTER (WHERE dedupe_key <> CASE WHEN position('@' IN lower(btrim(email_normalized))) > 0 THEN 'email:' || lower(btrim(email_normalized)) WHEN nullif(regexp_replace(regexp_replace(lower(btrim(primary_handle)), '^@+', ''), '/+$', ''), '') IS NOT NULL THEN 'handle:' || regexp_replace(regexp_replace(lower(btrim(primary_handle)), '^@+', ''), '/+$', '') ELSE dedupe_key END) AS key_drift_count,
  count(DISTINCT dedupe_key) FILTER (WHERE coalesce(to_jsonb(contacts) -> 'purpose_tags', '[]'::jsonb) ? 'fundraising') AS fundraising_people,
  count(DISTINCT dedupe_key) FILTER (WHERE coalesce(to_jsonb(contacts) -> 'purpose_tags', '[]'::jsonb) ? 'launch') AS launch_people,
  count(DISTINCT dedupe_key) FILTER (WHERE coalesce(to_jsonb(contacts) -> 'purpose_tags', '[]'::jsonb) ? 'hiring') AS hiring_people,
  count(DISTINCT dedupe_key) FILTER (WHERE coalesce(to_jsonb(contacts) -> 'purpose_tags', '[]'::jsonb) ? 'customer') AS customer_people,
  count(*) FILTER (WHERE jsonb_array_length(coalesce(to_jsonb(contacts) -> 'purpose_tags', '[]'::jsonb)) > 0 AND jsonb_array_length(coalesce(to_jsonb(contacts) -> 'source_tags', '[]'::jsonb)) > 0) AS purpose_and_source_tagged,
  count(*) FILTER (WHERE to_jsonb(contacts) ->> 'segment' = 'network') AS network_segment
FROM contacts
