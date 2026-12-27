import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ListRow } from './RailLinks';

it('exposes a named link and a separate row menu', () => {
  render(
    <ListRow
      row={{
        label: 'Spotify',
        provider: 'spotify',
        url: 'https://example.com/music',
      }}
    />
  );
  expect(screen.getByRole('link', { name: /Spotify/ })).toHaveAttribute(
    'href',
    'https://example.com/music'
  );
  expect(
    screen.getByRole('button', { name: /Spotify actions/i })
  ).toBeInTheDocument();
});
