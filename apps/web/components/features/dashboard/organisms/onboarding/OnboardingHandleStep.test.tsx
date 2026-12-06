import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OnboardingHandleStep } from './OnboardingHandleStep';

function renderStep(
  overrides: Partial<ComponentProps<typeof OnboardingHandleStep>> = {}
) {
  const onSubmit = vi.fn(event => event?.preventDefault());
  const onHandleChange = vi.fn();
  render(
    <OnboardingHandleStep
      title='Claim your handle'
      handleInput='sashawaves'
      isHydrated
      handleValidation={{
        available: true,
        checking: false,
        error: null,
        clientValid: true,
        suggestions: [],
      }}
      stateError={null}
      isSubmitting={false}
      isTransitioning={false}
      ctaDisabledReason={null}
      inputRef={{ current: null }}
      onHandleChange={onHandleChange}
      onSubmit={onSubmit}
      {...overrides}
    />
  );
  return { onSubmit, onHandleChange };
}

describe('OnboardingHandleStep keyboard focus', () => {
  it('rings the whole pill on input focus and keeps submit reachable by keyboard', async () => {
    const { onSubmit } = renderStep();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Claim your handle' })
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.tab();
    const input = screen.getByRole('textbox', { name: 'Claim Your Handle' });
    expect(input).toHaveFocus();
    // The pill (prefix + input + submit) owns the ring; the bare input paints
    // none, so no square ring can show inside the rounded field.
    const field = input.closest("[data-component='composite-field']");
    expect(field).not.toBeNull();
    expect(field).toHaveAttribute('data-shape', 'pill');
    expect(input).not.toHaveClass('focus-ring-themed');

    await user.tab();
    const submit = screen.getByRole('button', { name: 'Continue' });
    expect(submit).toHaveFocus();
    expect(submit).toHaveClass('focus-ring-themed');
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('keeps the field focus target when invalid and skips the disabled submit', async () => {
    const { onSubmit } = renderStep({
      stateError: 'That handle is unavailable',
      ctaDisabledReason: 'Choose another handle',
    });
    const user = userEvent.setup();
    await user.tab();
    const input = screen.getByRole('textbox', { name: 'Claim Your Handle' });
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.closest("[data-component='composite-field']")).not.toBeNull();
    expect(screen.getByTestId('handle-unavailable')).toHaveTextContent(
      'That handle is unavailable'
    );
    const submit = screen.getByRole('button', { name: 'Continue' });
    expect(submit).toBeDisabled();
    expect(submit).toHaveAccessibleDescription('Choose another handle');
    await user.tab();
    expect(submit).not.toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows the button spinner while submitting and prevents another submission', async () => {
    const { onSubmit } = renderStep({ isSubmitting: true });
    const submit = screen.getByRole('button', { name: 'Continue' });
    const spinner = screen.getByRole('status', { name: 'Loading' });
    expect(submit).toContainElement(spinner);
    expect(spinner).toHaveAttribute('data-tone', 'inverse');
    expect(submit).toBeDisabled();
    await userEvent.click(submit);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('OnboardingHandleStep handle URL', () => {
  it('groups the jov.ie/ prefix with the input so the URL reads as one string', () => {
    renderStep();
    const input = screen.getByRole('textbox', { name: 'Claim Your Handle' });
    const group = input.parentElement;

    // Prefix and handle share a gapless group; the submit button keeps the
    // outer row's gap. A gap here rendered as "jov.ie/ sashawaves".
    expect(group?.firstElementChild).toHaveTextContent('jov.ie/');
    expect(group?.className).not.toMatch(/\bgap-/);
    expect(
      group?.contains(screen.getByTestId('onboarding-handle-submit'))
    ).toBe(false);
  });
});
