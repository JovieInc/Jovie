import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  OnboardingHandleCheckCard,
  OnboardingSocialLinkCard,
} from './OnboardingToolStatusCards';

const useHandleAvailabilityQuery = vi.fn();

vi.mock('@/lib/queries/useHandleAvailabilityQuery', () => ({
  useHandleAvailabilityQuery: (...args: unknown[]) =>
    useHandleAvailabilityQuery(...args),
}));

describe('OnboardingToolStatusCards', () => {
  beforeEach(() => {
    useHandleAvailabilityQuery.mockReturnValue({
      data: { available: true },
      isLoading: false,
      isFetching: false,
    });
  });

  it('edits the proposed handle in a host-drawn field', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <OnboardingHandleCheckCard
        state='output-available'
        output={{ action: 'check_handle', handle: 'alexexample' }}
        onConfirmHandle={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Change Handle' }));
    const input = screen.getByRole('textbox', { name: 'Edit Proposed Handle' });
    expect(input).toHaveAttribute('data-host-drawn');
    await user.clear(input);
    await user.type(input, 'alex.example');
    expect(input).toHaveValue('alex.example');
    expect(screen.getByTestId('onboarding-handle-status')).toHaveTextContent(
      'is being checked'
    );
    await expectNoA11yViolations(container);
  });

  it('headlines short handles as too short, not taken', () => {
    useHandleAvailabilityQuery.mockReturnValue({
      data: { available: false },
      isLoading: false,
      isFetching: false,
    });

    render(
      <OnboardingHandleCheckCard
        state='output-available'
        output={{ action: 'check_handle', handle: 'a' }}
        onConfirmHandle={vi.fn()}
      />
    );

    const status = screen.getByTestId('onboarding-handle-status');
    expect(status).toHaveTextContent('is too short');
    expect(status).not.toHaveTextContent('is taken');
  });

  it('headlines reserved handles as reserved, not taken', () => {
    useHandleAvailabilityQuery.mockReturnValue({
      data: { available: false },
      isLoading: false,
      isFetching: false,
    });

    render(
      <OnboardingHandleCheckCard
        state='output-available'
        output={{ action: 'check_handle', handle: 'admin' }}
        onConfirmHandle={vi.fn()}
      />
    );

    const status = screen.getByTestId('onboarding-handle-status');
    expect(status).toHaveTextContent('is reserved');
    expect(status).not.toHaveTextContent('is taken');
  });

  it('keeps true collisions as taken', () => {
    useHandleAvailabilityQuery.mockReturnValue({
      data: { available: false, suggestedAlternatives: ['takenhandle1'] },
      isLoading: false,
      isFetching: false,
    });

    render(
      <OnboardingHandleCheckCard
        state='output-available'
        output={{ action: 'check_handle', handle: 'takenhandle' }}
        onConfirmHandle={vi.fn()}
      />
    );

    expect(screen.getByTestId('onboarding-handle-status')).toHaveTextContent(
      'is taken'
    );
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
