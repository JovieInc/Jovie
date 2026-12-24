import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  OnboardingStepFrame,
  OnboardingStepHeading,
} from './OnboardingStepFrame';

describe('OnboardingStepFrame', () => {
  it('shows the faded 20px mark when no account menu replaces it', () => {
    const { container, rerender } = render(
      <OnboardingStepFrame>step</OnboardingStepFrame>
    );
    const mark = container.querySelector('.system-b-onboarding-step-mark');
    expect(mark).toHaveAttribute('data-brand-mark-size', '20');

    rerender(
      <OnboardingStepFrame trailing={<button type='button'>Menu</button>}>
        step
      </OnboardingStepFrame>
    );
    expect(
      container.querySelector('.system-b-onboarding-step-mark')
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument();
  });

  it('opens a step with one level-one headline and its gray line', async () => {
    const { container } = render(
      <OnboardingStepHeading
        title='Who are you?'
        detail='The name on your music'
      />
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Who are you?' })
    ).toBeInTheDocument();
    expect(screen.getByText('The name on your music')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
