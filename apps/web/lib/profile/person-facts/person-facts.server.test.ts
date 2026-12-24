import { drizzle } from 'drizzle-orm/pg-proxy';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  PERSON_FACT_VISIBILITIES,
  type PersonFactVisibility,
} from './registry';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  access: vi.fn(),
  facts: vi.fn(),
  atomic: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: mocks.access,
}));
vi.mock('@/lib/auth/session', () => ({ requireAuth: mocks.auth }));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: mocks.atomic,
}));
vi.mock('@/lib/db', () => ({
  db: drizzle(async (sql, params) => ({
    rows: await mocks.facts({ sql, params }),
  })),
}));

const {
  getPersonFacts,
  getPublicAboutFacts,
  getPublicPersonFacts,
  PersonFactsVersionConflict,
  setPersonFact,
  setProfileRoles,
} = await import('./person-facts.server');

const profileId = '11111111-1111-4111-8111-111111111111';

describe('getPublicAboutFacts', () => {
  it('skips the fact read for profiles without an About fact role', async () => {
    mocks.facts.mockClear();
    mocks.facts.mockResolvedValueOnce([[['artist']]]);
    expect(await getPublicAboutFacts(profileId)).toBeNull();
    expect(mocks.facts).toHaveBeenCalledTimes(1);
    expect(mocks.facts).toHaveBeenLastCalledWith({
      sql: expect.stringContaining('"creator_profiles"."is_public" = $2'),
      params: [profileId, true, 1],
    });
  });

  it('returns roles with only public facts for an About fact role', async () => {
    mocks.facts.mockClear();
    mocks.facts
      .mockResolvedValueOnce([[['artist', 'model']]])
      .mockResolvedValueOnce([
        ['height', { mm: 1778 }, 'public'],
        ['waist', { mm: 610 }, 'on_request'],
        ['hips', { mm: 890 }, 'private'],
      ]);
    expect(await getPublicAboutFacts(profileId)).toEqual({
      roles: ['artist', 'model'],
      facts: [{ fieldKey: 'height', value: { mm: 1778 } }],
    });
    expect(mocks.facts).toHaveBeenCalledTimes(2);
  });
});

describe('getPublicPersonFacts', () => {
  it('filters by profile and visibility in SQL and excludes every non-public fact', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...PERSON_FACT_VISIBILITIES)),
        async visibilities => {
          const rows = visibilities.map(
            (visibility: PersonFactVisibility, index) => ({
              fieldKey: String(index),
              visibility,
              value: { text: `fact ${index}` },
            })
          );
          mocks.facts.mockResolvedValueOnce(
            rows.map(row => [row.fieldKey, row.value, row.visibility])
          );
          expect(await getPublicPersonFacts(profileId)).toEqual(
            rows.flatMap(({ visibility, ...fact }) =>
              visibility === 'public' ? [fact] : []
            )
          );
          expect(mocks.facts).toHaveBeenLastCalledWith({
            sql: expect.stringContaining(
              'where ("creator_person_facts"."creator_profile_id" = $1 and "creator_person_facts"."visibility" = $2 and "creator_profiles"."is_public" = $3)'
            ),
            params: [profileId, 'public', true],
          });
        }
      )
    );
  });

  it('redacts the birth year when only the month and day are public', async () => {
    mocks.facts.mockResolvedValueOnce([
      ['birth_date', { date: '2000-02-29', monthDayOnly: true }, 'public'],
    ]);
    expect(await getPublicPersonFacts(profileId)).toEqual([
      {
        fieldKey: 'birth_date',
        value: { date: '--02-29', monthDayOnly: true },
      },
    ]);
  });
});

describe('owner person fact operations', () => {
  const actorId = '22222222-2222-4222-8222-222222222222';

  function setup(
    revision: { profileEditVersion: number }[] = [{ profileEditVersion: 8 }]
  ) {
    const where = vi.fn();
    const set = vi.fn(() => ({ where }));
    const orderBy = vi
      .fn()
      .mockResolvedValue([{ fieldKey: 'height', visibility: 'private' }]);
    const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    const insert = vi.fn(() => ({ values }));
    where.mockReturnValue({ returning: vi.fn().mockResolvedValue(revision) });
    const tx = {
      select: () => ({
        from: () => ({
          where: () =>
            Object.assign(Promise.resolve([{ version: 7 }]), { orderBy }),
        }),
      }),
      update: () => ({ set }),
      insert,
    };
    mocks.auth.mockResolvedValue(actorId);
    mocks.access.mockResolvedValue({ ok: true, ownerUserId: actorId });
    mocks.atomic.mockImplementation(operation => operation(tx));
    return { insert, set, values, onConflictDoUpdate };
  }

  it('allows the owner to retrieve private facts and rejects other actors', async () => {
    setup();
    await expect(getPersonFacts(profileId)).resolves.toEqual([
      { fieldKey: 'height', visibility: 'private' },
    ]);
    mocks.access.mockResolvedValueOnce({ ok: true, ownerUserId: profileId });
    await expect(getPersonFacts(profileId)).rejects.toThrow('profile owner');
  });

  it('upserts only the validated shape after a successful revision update', async () => {
    const { values, onConflictDoUpdate } = setup();
    await expect(
      setPersonFact(
        profileId,
        'height',
        { mm: 1778, extra: 'ignored' },
        'private'
      )
    ).resolves.toEqual({ profileEditVersion: 8 });
    expect(values).toHaveBeenCalledWith({
      creatorProfileId: profileId,
      fieldKey: 'height',
      value: { mm: 1778 },
      visibility: 'private',
    });
    expect(onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        set: {
          value: { mm: 1778 },
          visibility: 'private',
          updatedAt: expect.any(Date),
        },
      })
    );
  });

  it('rejects stale edits before writing facts', async () => {
    const { insert } = setup([]);
    await expect(
      setPersonFact(profileId, 'height', { mm: 1778 }, 'private', 6)
    ).rejects.toBeInstanceOf(PersonFactsVersionConflict);
    expect(insert).not.toHaveBeenCalled();
  });

  it('preserves owner role order and removes duplicates', async () => {
    const { set } = setup();
    await expect(
      setProfileRoles(profileId, ['model', 'artist', 'model'], 7)
    ).resolves.toEqual({ profileEditVersion: 8 });
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ roles: ['model', 'artist'] })
    );
  });
});
