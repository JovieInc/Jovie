import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PROFILE_SUMMARY_CLASSNAME } from './ProfileContactSidebarSections';
import {
  ProfileBentoSkeleton,
  ProfileEditorSkeleton,
  useProfileRailTimeout,
} from './ProfileRailSkeleton';

describe('ProfileBentoSkeleton', () => {
  it('uses the summary inset and mirrors each block box', async () => {
    const { container } = render(<ProfileBentoSkeleton />);
    const skeleton = screen.getByTestId('profile-preview-summary-skeleton');
    expect(skeleton.className).toBe(PROFILE_SUMMARY_CLASSNAME);
    expect(skeleton).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('profile-preview-skeleton-avatar')).toHaveClass(
      'size-10'
    );
    expect(
      screen.getByTestId('profile-preview-skeleton-share-row')
    ).toHaveClass('h-8');
    expect(screen.getByTestId('profile-rail-activity')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

describe('ProfileEditorSkeleton', () => {
  it('keeps the tabbed editor placeholder for deep-linked edit mode', async () => {
    const { container } = render(<ProfileEditorSkeleton />);
    const skeleton = screen.getByTestId('profile-editor-skeleton');
    expect(skeleton.lastElementChild?.children).toHaveLength(5);
    await expectNoA11yViolations(container);
  });
});

it('cancels the old deadline and gives a reopened profile a fresh wait', () => {
  vi.useFakeTimers();
  try {
    const { result, rerender } = renderHook(useProfileRailTimeout, {
      initialProps: true,
    });
    act(() => {
      vi.advanceTimersByTime(9_000);
    });
    rerender(false);
    rerender(true);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(9_000);
    });
    expect(result.current).toBe(true);
    rerender(false);
    expect(result.current).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
