import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { BASE_URL } from '@/constants/app';
import { merchItemPath, resolveItemLink } from './item-path';

const dir = dirname(fileURLToPath(import.meta.url));

it('resolves a same-origin release path without a credential', () => {
  expect(resolveItemLink('/artist/song')).toEqual({
    plain: `${BASE_URL}/artist/song`,
    copy: `${BASE_URL}/artist/song`,
  });
});

it('builds a merch path only for a real handle and merch id', () => {
  expect(
    merchItemPath('Artist', 'merch-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
  ).toBe('/artist/merch/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  expect(merchItemPath('artist', 'not-a-uuid')).toBeNull();
});

it('keeps path resolution off the artist-midnight eligibility graph', () => {
  const pathSource = readFileSync(join(dir, 'item-path.ts'), 'utf8');
  const copySource = readFileSync(
    join(
      dir,
      '../../components/features/dashboard/organisms/releases/release-actions.tsx'
    ),
    'utf8'
  );
  expect(pathSource).not.toMatch(
    /from ['"][^'"]*(release-time|release-phase|public-release-eligibility)/
  );
  expect(copySource).toMatch(/from '@\/lib\/library\/item-path'/);
  expect(copySource).not.toMatch(/from '@\/lib\/library\/item-link'/);
});
