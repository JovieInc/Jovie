import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { UpgradeScreenSkeleton } from './UpgradeScreenSkeleton';

describe('UpgradeScreenSkeleton', () => {
  it.each(['offer', 'confirmation'] as const)(
    'holds the %s geometry with no text and announces loading',
    async variant => {
      const { container } = render(<UpgradeScreenSkeleton variant={variant} />);
      expect(screen.getByTestId('upgrade-screen-skeleton')).toBeInTheDocument();
      expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
      expect(screen.getByTestId('onboarding-step-frame')).toContainElement(
        screen.getByRole('main')
      );
      expect(
        container.querySelector('.system-b-onboarding-step-heading')
      ).toHaveAttribute('role', 'status');
      expect(container.querySelector('h1')).toBeNull();
      expect(container.querySelector('.rounded-t-3xl')).toBeNull();
      await expectNoA11yViolations(container);
    }
  );
});
