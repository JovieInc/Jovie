import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OnboardingInterviewModalLazy } from './OnboardingInterviewModalLazy';

const loaded = vi.hoisted(() => vi.fn());
vi.mock('@/components/onboarding/OnboardingInterviewModal', () => {
  loaded();
  return { OnboardingInterviewModal: () => <div role='dialog'>Interview</div> };
});

it('loads the interview only when asked, and keeps it once the param is gone', async () => {
  const { rerender } = render(
    <OnboardingInterviewModalLazy initialRequested={false} />
  );
  expect(loaded).not.toHaveBeenCalled();
  rerender(<OnboardingInterviewModalLazy initialRequested />);
  const dialog = await screen.findByRole('dialog');
  rerender(<OnboardingInterviewModalLazy initialRequested={false} />);
  expect(screen.getByRole('dialog')).toBe(dialog);
});
