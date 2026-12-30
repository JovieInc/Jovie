import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  OnboardingStepFrame,
  OnboardingStepHeading,
} from './OnboardingStepFrame';

describe('OnboardingStepFrame', () => {
  it('keeps a composed heading and the skip-link destination on checkout', () => {
    render(
      <OnboardingStepFrame mainId='main-content'>
        <OnboardingStepHeading
          title={
            <>
              <span>One</span> <span>title</span>
            </>
          }
          detail='Detail'
        />
      </OnboardingStepFrame>
    );
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'One title' })
    );
  });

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

  it('grows its header for account details, so they push the step down instead of covering it', () => {
    render(
      <OnboardingStepFrame
        trailing={<p data-testid='details'>Account details</p>}
      >
        step
      </OnboardingStepFrame>
    );
    const details = screen.getByTestId('details');
    const header = screen.getByRole('banner');
    expect(header).toContainElement(details);
    expect(header).toHaveClass('min-h-14');
    expect(header).not.toHaveClass('h-14');
    expect(
      header.compareDocumentPosition(screen.getByRole('main')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('holds Back before the mark on the steps that have it (JOV-17962)', () => {
    render(
      <OnboardingStepFrame leading={<button type='button'>Back</button>}>
        step
      </OnboardingStepFrame>
    );
    const header = screen.getByRole('banner');
    expect(header.firstElementChild).toBe(
      screen.getByRole('button', { name: 'Back' })
    );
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
