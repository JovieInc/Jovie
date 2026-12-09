import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createPilotReviewCase } from '@/lib/ovie/review-inbox/pilot-fixture';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReviewInboxEditorialView } from './ReviewInboxEditorialView';

describe('ReviewInboxEditorialView', () => {
  it('shows approval disclosure and enables accept only after changes', () => {
    const props = {
      busy: false,
      onRequestChanges: vi.fn(),
      onAcceptV2: vi.fn(),
    };
    const { rerender } = render(
      <ReviewInboxEditorialView
        pilotCase={createPilotReviewCase()}
        {...props}
      />
    );
    expect(screen.getByTestId('review-inbox-approval-disclosure')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept V2' })).toBeDisabled();
    rerender(
      <ReviewInboxEditorialView
        pilotCase={{
          ...createPilotReviewCase(),
          lifecycle: 'changes_requested',
          activeRevision: 'v2',
        }}
        {...props}
      />
    );
    expect(screen.getByRole('button', { name: 'Accept V2' })).toBeEnabled();
  });

  it('has no a11y violations on the awaiting-review decision', async () => {
    const { container } = render(
      <ReviewInboxEditorialView
        pilotCase={createPilotReviewCase()}
        busy={false}
        onRequestChanges={vi.fn()}
        onAcceptV2={vi.fn()}
      />
    );
    await expectNoA11yViolations(container);
  });

  it('requests changes from the awaiting-review decision', async () => {
    const user = userEvent.setup();
    const onRequestChanges = vi.fn();
    render(
      <ReviewInboxEditorialView
        pilotCase={createPilotReviewCase()}
        busy={false}
        onRequestChanges={onRequestChanges}
        onAcceptV2={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Request Changes' }));
    expect(onRequestChanges).toHaveBeenCalledOnce();
  });
});
