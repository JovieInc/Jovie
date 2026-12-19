BEGIN;
SELECT 1 / (current_database() = 'library_search_ratchet' AND inet_server_addr() IS NULL)::integer;
SELECT 1 / (count(*) = 1)::integer
FROM creator_profiles WHERE username_normalized = 'browse-ready-user';

DELETE FROM discog_releases
WHERE creator_profile_id = (SELECT id FROM creator_profiles WHERE username_normalized = 'browse-ready-user')
  AND ((slug = 'browse-test-single' AND title = 'Browse Test Single')
    OR slug ~ '^library-bench-fixture-[0-9]+$');

DELETE FROM youtube_videos
WHERE creator_profile_id = (SELECT id FROM creator_profiles WHERE username_normalized = 'browse-ready-user')
  AND channel_id = 'library-bench-fixture-channel';

INSERT INTO discog_releases (creator_profile_id, title, slug, release_date, release_type, status, total_tracks)
SELECT c.id,
       format('Fixture %s %s', CASE WHEN n % 2 = 1 THEN 'OrbitX' ELSE 'OrbitY' END, lpad(n::text, 4, '0')),
       format('library-bench-fixture-%s', n),
       '2025-01-01'::timestamp + n * interval '1 minute',
       'single', 'released', 0
FROM creator_profiles c CROSS JOIN generate_series(1, least(:row_count - 1, 500)) n
WHERE c.username_normalized = 'browse-ready-user';

INSERT INTO youtube_videos (creator_profile_id, channel_id, video_id, title, url, published_at, privacy_status, content_type)
SELECT c.id, 'library-bench-fixture-channel', 'benchV' || lpad(n::text, 5, '0'),
       format('Fixture %s Video %s', CASE WHEN n % 2 = 1 THEN 'OrbitX' ELSE 'OrbitY' END, lpad(n::text, 4, '0')),
       format('https://example.invalid/library-bench-video/%s', n),
       '2025-01-01'::timestamp + n * interval '1 minute',
       'private', 'other'
FROM creator_profiles c CROSS JOIN generate_series(1, greatest(:row_count - 501, 0)) n
WHERE c.username_normalized = 'browse-ready-user';
COMMIT;
