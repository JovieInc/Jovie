import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { captureErrorInSentry } from '@/lib/errors/capture';
import { SignupRecovery } from './SignupRecovery';

vi.mock('@/lib/errors/capture', () => ({ captureErrorInSentry: vi.fn() }));

it.each([
  ['(dynamic)/start', APP_ROUTES.SUPPORT],
  ['claim', APP_ROUTES.SUPPORT],
  ['onboarding/checkout', APP_ROUTES.DASHBOARD],
  ['billing/success', APP_ROUTES.DASHBOARD],
] as const)('offers a separate exit if %s keeps failing', (context, href) => {
  const error = new Error('test error');
  render(<SignupRecovery context={context} error={error} />);
  expect(screen.getByTestId('onboarding-step-frame')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try Again' })).toBeEnabled();
  expect(screen.getByRole('link')).toHaveAttribute('href', href);
  expect(captureErrorInSentry).toHaveBeenCalledWith(error, context, {
    digest: undefined,
  });
});
