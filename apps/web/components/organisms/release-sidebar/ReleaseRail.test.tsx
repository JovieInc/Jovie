import { screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { ReleaseRail } from './ReleaseRail';

it.each([false, true])(
  'shows scheduled availability and zero clicks for work=%s',
  work => {
    renderWithQueryClient(
      <ReleaseRail
        work={work}
        release={{
          id: 'ferry',
          title: 'Night Ferry',
          smartLinkPath: '/ivo/night-ferry',
          releaseType: 'single',
          status: 'scheduled',
          providers: [],
        }}
        artist='Ivo Lindqvist'
        tracks={1}
        isOpen
        onClose={vi.fn()}
        actions={[]}
        showCredits={false}
        analyticsOverride={{
          totalClicks: 0,
          last7DaysClicks: 0,
          lastClickAt: null,
          providerClicks: [],
        }}
        blocker='Opens 2027-01-08'
      />
    );
    expect(screen.getByText('Public on Jan 8')).toBeVisible();
    expect(screen.queryByText('Public')).toBeNull();
    expect(
      screen.getAllByTestId('key-value').map(node => node.textContent)
    ).toEqual(['0', '0']);
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      expect.stringContaining('/ivo/night-ferry')
    );
  }
);
