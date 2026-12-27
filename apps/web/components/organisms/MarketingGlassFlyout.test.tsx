import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MarketingGlassFlyout } from './MarketingGlassFlyout';

it('marks the current destination and keeps the closed panel inert', () => {
  const menu = {
    id: 'product',
    label: 'Product',
    heading: 'Product',
    links: [
      { label: 'Pay', href: '/pay' },
      { label: 'Pricing', href: '/pricing' },
    ],
  } as const;
  const { rerender, container } = render(
    <MarketingGlassFlyout menu={menu} open pathname='/pay' />
  );
  expect(screen.getByRole('link', { name: 'Pay' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(screen.getByRole('link', { name: 'Pricing' })).not.toHaveAttribute(
    'aria-current'
  );
  rerender(<MarketingGlassFlyout menu={menu} open={false} />);
  expect(container.firstElementChild).toHaveAttribute('inert');
  expect(screen.queryByRole('link')).toBeNull();
});
