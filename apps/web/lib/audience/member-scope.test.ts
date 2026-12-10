import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { audienceMemberInProfile } from './member-scope';

describe('audienceMemberInProfile', () => {
  it('binds the member id to the creator profile', () => {
    const query = new PgDialect().sqlToQuery(
      audienceMemberInProfile(
        '123e4567-e89b-12d3-a456-426614174099',
        '123e4567-e89b-12d3-a456-426614174000'
      )
    );

    expect(query.sql).toContain('"audience_members"."id"');
    expect(query.sql).toContain('"audience_members"."creator_profile_id"');
    expect(query.params).toEqual([
      '123e4567-e89b-12d3-a456-426614174099',
      '123e4567-e89b-12d3-a456-426614174000',
    ]);
  });
});
