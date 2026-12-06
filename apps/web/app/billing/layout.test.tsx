import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-nonce': 'fixture-nonce' }),
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'buyer' }),
}));
vi.mock('@/components/providers/ResolvedClientProviders', () => ({
  ResolvedClientProviders: ({
    children,
    themeNonce,
  }: {
    children: ReactNode;
    themeNonce?: string;
  }) => <div data-theme-nonce={themeNonce}>{children}</div>,
}));

import BillingLayout from './layout';

it('passes the billing request nonce to the client providers', async () => {
  render(await BillingLayout({ children: <span>Billing receipt</span> }));
  expect(
    screen.getByText('Billing receipt').closest('[data-theme-nonce]')
  ).toHaveAttribute('data-theme-nonce', 'fixture-nonce');
});
