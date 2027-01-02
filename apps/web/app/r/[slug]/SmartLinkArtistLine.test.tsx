import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SmartLinkArtistLine } from './SmartLinkArtistLine';

it('falls back to the owner and leaves an unlinked guest as plain text', async () => {
  const { container } = render(
    <SmartLinkArtistLine
      artist={{ name: 'Ari Vale', handle: 'ari-vale' }}
      primaryArtists={[]}
      featuredArtists={[{ name: 'Lio Fern', handle: null }]}
    />
  );
  expect(screen.getByRole('link', { name: 'Ari Vale' })).toHaveAttribute(
    'href',
    '/ari-vale'
  );
  expect(screen.getByText('Lio Fern').closest('a')).toBeNull();
  await expectNoA11yViolations(container);
});
