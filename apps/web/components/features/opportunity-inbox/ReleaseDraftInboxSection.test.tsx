import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseDraftInboxSection } from './ReleaseDraftInboxSection';
import {
  draftedBeforeChecks,
  heldPost,
  textDraft,
} from './release-draft-inbox-fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/feedback', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe('ReleaseDraftInboxSection', () => {
  it('lists each open draft under one heading', async () => {
    const { container } = render(
      <ReleaseDraftInboxSection
        items={[textDraft, heldPost, draftedBeforeChecks]}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Release Drafts' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.getAllByTestId('release-draft-hold')).toHaveLength(2);
    await expectNoA11yViolations(container);
  });

  it('renders nothing without drafts', () => {
    const { container } = render(<ReleaseDraftInboxSection items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
