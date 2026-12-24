import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = join(
  process.cwd(),
  'drizzle/migrations/0209_library_creator_video_placements.sql'
);

describe('creator video placements migration', () => {
  it('forces private row-level security on every placement table', async () => {
    const sql = await readFile(migration, 'utf8');
    for (const table of [
      'creator_video_placement_imports',
      'creator_video_placements',
      'creator_video_placement_snapshots',
    ]) {
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      expect(sql).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      expect(sql).toContain(
        `CREATE POLICY "${table}_private_access" ON "${table}" FOR ALL\n  USING (can_manage_private_creator_profile(creator_profile_id))`
      );
      expect(sql).toContain(`${table}_owner_bridge`);
    }
  });

  it('keys placements by workspace, recording, platform and video', async () => {
    const sql = await readFile(migration, 'utf8');
    expect(sql).toContain(
      '"creator_video_placements" USING btree ("creator_profile_id","recording_id","platform","platform_video_id")'
    );
    expect(sql).toContain(
      '"creator_video_placement_snapshots" USING btree ("placement_id","source","observed_at")'
    );
  });
});
