import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { peopleRailFixture } from '@/tests/fixtures/people-rail-fixtures';
import { AddConnectionRail } from './AddConnectionRail';

it('keeps the review step disabled until detection and lets the artist go back', async () => {
  const user = userEvent.setup();
  const review = vi.fn();
  render(
    <TooltipProvider>
      <AddConnectionRail
        data={peopleRailFixture('full').workspace}
        onCandidatePreview={vi.fn()}
        onClose={vi.fn()}
        onReviewCandidate={review}
        onReviewSuggestions={vi.fn()}
        suggestedCount={2}
        suggestionsLoading={false}
      />
    </TooltipProvider>
  );
  await user.click(screen.getByRole('button', { name: 'Add Public Profile' }));
  expect(screen.getByRole('button', { name: 'Review Profile' })).toBeDisabled();
  await user.type(screen.getByRole('textbox'), 'https://example.test/kite');
  await user.click(screen.getByRole('button', { name: 'Review Profile' }));
  expect(review).toHaveBeenCalledOnce();
  await user.click(screen.getByRole('button', { name: 'More Actions' }));
  await user.click(await screen.findByText('Back'));
  expect(
    screen.getByRole('button', { name: 'Add Public Profile' })
  ).toBeVisible();
});
