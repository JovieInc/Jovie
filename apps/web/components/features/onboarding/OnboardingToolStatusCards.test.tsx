import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  OnboardingHandleConfirmedCard,
  OnboardingSocialLinkCard,
} from './OnboardingToolStatusCards';

describe('OnboardingToolStatusCards', () => {
  it('keeps the chosen address as a quiet line in the transcript', async () => {
    const { container } = render(
      <OnboardingHandleConfirmedCard handle='alexexample' />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Handle confirmed@alexexample'
    );
    expect(screen.queryByRole('button')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('attaches a full social link', async () => {
    const user = userEvent.setup();
    const onAttachAccount = vi.fn();
    render(
      <OnboardingSocialLinkCard
        state='output-available'
        output={{ action: 'propose_social_link', url: 'https://instagram.com' }}
        onAttachAccount={onAttachAccount}
      />
    );
    const input = screen.getByRole('textbox', { name: 'Social Profile URL' });
    await user.clear(input);
    await user.type(input, 'https://instagram.com/alexexample');
    await user.click(screen.getByTestId('onboarding-attach-account'));
    expect(onAttachAccount).toHaveBeenCalledWith(
      'https://www.instagram.com/alexexample/'
    );
  });
});
