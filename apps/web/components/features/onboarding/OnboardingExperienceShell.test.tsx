import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OnboardingExperienceShell } from './OnboardingExperienceShell';

function renderShell(
  overrides: Partial<
    React.ComponentProps<typeof OnboardingExperienceShell>
  > = {}
) {
  return render(
    <OnboardingExperienceShell
      data-testid='onboarding-shell'
      sidebar={<nav aria-label='Onboarding Steps'>Handle</nav>}
      sidebarTitle='Jovie Setup'
      topBar={<p>Step 1 of 4</p>}
      footer={<p>Need help?</p>}
      {...overrides}
    >
      <h1>Claim your handle</h1>
    </OnboardingExperienceShell>
  );
}

describe('OnboardingExperienceShell certificate', () => {
  it('renders the framed standalone shell axe-clean', async () => {
    const { container } = renderShell();

    expect(screen.getByTestId('onboarding-stage-framed')).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: 'Onboarding Steps' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders the flat embedded shell axe-clean', async () => {
    const { container } = renderShell({
      mode: 'embedded',
      stageVariant: 'flat',
      stableStageHeight: 'tall',
    });

    expect(screen.getByTestId('onboarding-stage-flat')).toHaveAttribute(
      'data-stage-variant',
      'flat'
    );
    await expectNoA11yViolations(container);
  });

  it('renders the v1 visual variant and its empty frame slots axe-clean', async () => {
    const { container } = renderShell({
      visualVariant: 'v1',
      sidebar: undefined,
      sidebarTitle: undefined,
      topBar: undefined,
      footer: undefined,
      sidePanel: undefined,
    });

    expect(screen.getByTestId('onboarding-shell')).toHaveAttribute(
      'data-onboarding-visual-variant',
      'v1'
    );
    expect(screen.queryByRole('navigation')).toBeNull();
    await expectNoA11yViolations(container);
  });
});
