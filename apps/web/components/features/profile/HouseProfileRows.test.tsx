import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HouseProfileRows } from './HouseProfileRows';

it('only makes topics with a destination interactive', () => {
  render(
    <HouseProfileRows
      intro='Help'
      rows={[
        { topic: 'Billing', description: 'Charges and canceling.' },
        { topic: 'Support', href: '/support' },
      ]}
    />
  );
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'Support' })).toHaveAttribute(
    'href',
    '/support'
  );
  expect(screen.getByText('Charges and canceling.')).toBeVisible();
});
