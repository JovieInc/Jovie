import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistStoryClaim } from './ArtistStoryClaim';

it('offers one keyboard-accessible link to start a profile', async () => {
  const user = userEvent.setup();
  const { container } = render(<ArtistStoryClaim />);
  const link = screen.getByRole('link', { name: 'Claim your profile' });
  expect(link).toHaveAttribute('href', APP_ROUTES.START);
  await user.tab();
  expect(link).toHaveFocus();
  await expectNoA11yViolations(container);
});
