import { describe, expect, it } from 'vitest';
import { PUBLIC_PROFILE_ELEMENTS } from '@/lib/profile/public-profile-elements';
import { ProfileUpdateSchema, parseProfileUpdates } from './validation';

describe('dashboard profile username updates', () => {
  it('rejects renaming a profile to the token-only claim fixture', () => {
    const result = ProfileUpdateSchema.safeParse({
      username: 'e2eclaimartist',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        'This handle is reserved and cannot be used'
      );
    }
  });

  it('keeps legitimate profile renames available', () => {
    expect(
      ProfileUpdateSchema.safeParse({ username: 'realartist' }).success
    ).toBe(true);
  });

  it('saves other fields when the owned handle is a reserved fixture', () => {
    const result = parseProfileUpdates(
      {
        username: 'browse-ready-user',
        careerHighlights: 'Golden path test',
      },
      { currentUsername: 'browse-ready-user' }
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.parsed.username).toBe('browse-ready-user');
    expect(result.parsed.careerHighlights).toBe('Golden path test');
  });

  it('still rejects claiming a reserved fixture from a different handle', () => {
    const result = parseProfileUpdates(
      { username: 'browse-ready-user', careerHighlights: 'Golden path test' },
      { currentUsername: 'real-artist' }
    );

    expect(result.ok).toBe(false);
  });
});

describe('owner searchability choice validation', () => {
  it.each([true, false])(
    'accepts the explicit boolean choice %s',
    searchable => {
      expect(
        ProfileUpdateSchema.parse({ settings: { searchable } }).settings
      ).toEqual({ searchable });
    }
  );

  it('does not insert a discovery choice when saving unrelated profile settings', () => {
    const parsed = ProfileUpdateSchema.parse({
      settings: { marketing_emails: false },
    });
    expect(parsed.settings).toEqual({ marketing_emails: false });
    expect(Object.hasOwn(parsed.settings ?? {}, 'searchable')).toBe(false);
  });

  it.each([null, 'false', 1, [], {}])(
    'rejects a malformed searchability choice %s',
    searchable => {
      expect(
        ProfileUpdateSchema.safeParse({ settings: { searchable } }).success
      ).toBe(false);
    }
  );
});

describe('staged public element policy', () => {
  it('does not accept a stored choice before all public readers enforce it', () => {
    const fields = Object.fromEntries(
      PUBLIC_PROFILE_ELEMENTS.map(key => [key, false])
    );
    expect(
      ProfileUpdateSchema.safeParse({
        settings: { public_fields: { version: 1, fields } },
      }).success
    ).toBe(false);
  });
});

describe('person facts unit preference', () => {
  it.each(['imperial', 'metric'])('accepts %s', personFactsUnit => {
    const parsed = ProfileUpdateSchema.parse({
      settings: { personFactsUnit, searchable: true },
    });
    expect(parsed.settings).toEqual({ personFactsUnit, searchable: true });
  });

  it('rejects unknown unit systems', () => {
    expect(
      ProfileUpdateSchema.safeParse({ settings: { personFactsUnit: 'other' } })
        .success
    ).toBe(false);
  });
});
