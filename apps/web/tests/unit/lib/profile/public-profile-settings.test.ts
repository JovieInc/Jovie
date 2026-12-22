import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  toPublicArtist,
  toPublicProfileSettings,
} from '@/lib/profile/public-profile-settings';
import type { CreatorProfile } from '@/types/db';

const WEB_ROOT = join(__dirname, '../../../..');

function sourceFiles(dir: string): string[] {
  return readdirSync(join(WEB_ROOT, dir), {
    recursive: true,
    withFileTypes: true,
  })
    .filter(entry => entry.isFile() && /(?<!\.test)\.tsx?$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name));
}

const PUBLIC_KEYS = [
  'allowArtworkDownloads',
  'allowProfilePhotoDownloads',
  'heroRoleLabel',
  'hide_branding',
  'hometown',
  'searchable',
  'showOldReleases',
];

describe('public profile settings', () => {
  it('keeps every key private unless it is on the public list', () => {
    // The column is an open record, so private keys are unbounded.
    const settings = Object.fromEntries(
      [...PUBLIC_KEYS, 'internalNote', 'addedNextYear'].map(key => [key, 'x'])
    );

    expect(Object.keys(toPublicProfileSettings(settings)).sort()).toEqual(
      PUBLIC_KEYS
    );
  });

  it('never carries a nested object along with a public key', () => {
    expect(
      toPublicProfileSettings({
        hometown: { reviewer: 'someone@example.test' },
        notifications: { artistEmailReady: true, address: 'a@example.test' },
      })
    ).toEqual({ notifications: { artistEmailReady: true } });
  });

  it.each([null, undefined, 'text', []])('returns {} for %j', value => {
    expect(toPublicProfileSettings(value)).toEqual({});
  });

  it('filters the artist that public pages send to the browser', () => {
    const artist = toPublicArtist({
      id: 'p1',
      settings: { heroRoleLabel: 'DJ', internalNote: 'sentinel' },
    } as unknown as CreatorProfile);

    expect(artist.settings).toEqual({ heroRoleLabel: 'DJ' });
  });

  it('is the only conversion used on public profile routes', () => {
    const offenders = sourceFiles('app/[username]').filter(file =>
      readFileSync(file, 'utf8').includes('convertCreatorProfileToArtist')
    );
    expect(offenders).toEqual([]);
  });
});
