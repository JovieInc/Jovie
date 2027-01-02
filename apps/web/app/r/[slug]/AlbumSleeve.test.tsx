import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AlbumSleeve } from './AlbumSleeve';

it('links each real song and totals only a complete running time', async () => {
  const tracks = [
    { title: 'Daybreak', slug: 'daybreak', trackNumber: 1, durationMs: 180000 },
    { title: 'Sunset', slug: 'sunset', trackNumber: 2, durationMs: 240000 },
  ];
  const { container, rerender } = render(
    <AlbumSleeve href='/ari-vale/shore' album={{ totalTracks: 2, tracks }} />
  );
  expect(screen.getByText('Album, 2 songs, 7 minutes')).toBeVisible();
  expect(screen.getByRole('link', { name: /Sunset/ })).toHaveAttribute(
    'href',
    '/ari-vale/shore/sunset'
  );
  await expectNoA11yViolations(container);
  rerender(<AlbumSleeve album={{ totalTracks: 3, tracks }} />);
  expect(screen.getByText('Album, 3 songs')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
});
