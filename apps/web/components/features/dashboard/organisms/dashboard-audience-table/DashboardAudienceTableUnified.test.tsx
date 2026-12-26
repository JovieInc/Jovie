import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from '@/components/feedback';
import { member as interactionMember } from '@/components/organisms/table/atoms/audienceMobileCard.test-fixtures';
import * as tableVirtualization from '@/components/organisms/table/organisms/useTableVirtualization';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { TableMetaProvider } from '@/contexts/TableMetaContext';
import { AudiencePanelProvider } from '@/features/dashboard/organisms/AudiencePanelContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { AudienceMember } from '@/types';
import { DashboardAudienceTableUnified } from './DashboardAudienceTableUnified';
import { DEFAULT_AUDIENCE_FILTERS } from './types';
import * as audienceUtils from './utils';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/app/audience',
  useSearchParams: () => new URLSearchParams(),
}));

function renderWithProviders(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <HeaderActionsProvider>
          <RightPanelProvider>
            <AudiencePanelProvider>
              <TableMetaProvider>{children}</TableMetaProvider>
            </AudiencePanelProvider>
          </RightPanelProvider>
        </HeaderActionsProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
  return render(ui, { wrapper });
}

function RegisteredRightPanel() {
  return useRightPanel();
}

function renderAudienceInteractions(unified = false, remove?: () => void) {
  return renderWithProviders(
    <>
      <DashboardAudienceTableUnified
        actionAdapter={remove ? { onBlockMember: remove } : undefined}
        mode='members'
        view='all'
        overview={
          unified
            ? {
                peopleCount: 1,
                baseline: 0,
                growth: [1],
                nowMs: 0,
                counts: { identified: 1, all: 1, contacts: 1, anonymous: 0 },
              }
            : undefined
        }
        rows={[interactionMember]}
        total={1}
        sort='lastSeen'
        direction='desc'
        onSortChange={() => undefined}
        onViewChange={() => undefined}
        onFiltersChange={() => undefined}
        filters={DEFAULT_AUDIENCE_FILTERS}
        subscriberCount={1}
      />
      <RegisteredRightPanel />
    </>
  );
}

describe('DashboardAudienceTableUnified', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['Cancel', 'Remove'])(
    'keeps removal behind confirmation: %s',
    async action => {
      const remove = vi.fn();
      renderAudienceInteractions(false, remove);
      const row = document
        .querySelector('table [data-table-person-cell]')
        ?.closest('tr') as HTMLElement;
      fireEvent.contextMenu(row);
      const item = await screen.findByRole('menuitem', {
        name: 'Remove From Audience…',
      });
      expect(row).toHaveAttribute('aria-selected', 'true');
      expect(screen.queryByTestId('audience-member-header-card')).toBeNull();
      fireEvent.click(item);
      expect(await screen.findByRole('alertdialog')).toHaveTextContent(
        'won’t cancel their alert sign-up'
      );
      expect(remove).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: action }));
      expect(remove).toHaveBeenCalledTimes(action === 'Cancel' ? 0 : 1);
    }
  );

  it.each(['click', 'Enter'])(
    'opens a person by %s from one table and keeps the row after close',
    async method => {
      renderAudienceInteractions(true);
      expect(document.querySelectorAll('thead tr')).toHaveLength(1);
      expect(screen.getAllByTestId('audience-overview')).toHaveLength(1);
      expect(
        screen.getByRole('button', { name: /All People 1/ })
      ).toHaveAttribute('aria-pressed', 'true');
      const row = document
        .querySelector('table [data-table-person-cell]')
        ?.closest('tr') as HTMLElement;
      if (method === 'click') fireEvent.click(row);
      else {
        row.focus();
        fireEvent.keyDown(row, { key: 'Enter' });
      }
      expect(
        await screen.findByTestId('audience-member-header-card')
      ).toHaveTextContent('Jamie Rivera');
      fireEvent.click(screen.getByRole('button', { name: /^close$/i }));
      expect(row).toHaveClass('audience-current');
      expect(
        screen.getByRole('button', { name: /All People 1/ })
      ).toHaveAttribute('aria-pressed', 'true');
    }
  );
  it.each(['mobile card', 'context menu'])(
    'opens the selected member details from the %s when the panel is closed',
    async entryPoint => {
      renderAudienceInteractions();
      expect(screen.getByTestId('audience-member-sidebar')).toHaveAttribute(
        'aria-hidden',
        'true'
      );

      if (entryPoint === 'mobile card') {
        fireEvent.click(
          screen.getByRole('button', {
            name: 'View details for Jamie Rivera',
          })
        );
      } else {
        const row = document
          .querySelector('table [data-table-person-cell]')
          ?.closest('tr');
        expect(row).not.toBeNull();
        fireEvent.contextMenu(row as HTMLElement);
        expect(await screen.findByRole('menu')).toHaveClass('p-1');
        fireEvent.click(
          await screen.findByRole('menuitem', { name: 'View Details' })
        );
      }

      await waitFor(() =>
        expect(
          screen.getByTestId('audience-member-sidebar')
        ).not.toHaveAttribute('aria-hidden', 'true')
      );
      expect(screen.getByTestId('audience-member-sidebar')).not.toHaveAttribute(
        'inert'
      );
      expect(
        screen.getByTestId('audience-member-header-card')
      ).toHaveTextContent('Jamie Rivera');
      expect(screen.getByTestId('audience-details-card')).toHaveTextContent(
        'jamie@example.com'
      );
    }
  );

  it('copies the contact with truthful feedback and leaves the details panel closed', async () => {
    const copy = vi
      .spyOn(audienceUtils, 'copyTextToClipboard')
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const success = vi.spyOn(toast, 'success');
    const error = vi.spyOn(toast, 'error');
    renderAudienceInteractions();

    const copyButtons = screen.getAllByRole('button', {
      name: 'Copy contact for Jamie Rivera',
    });
    expect(copyButtons).toHaveLength(2);
    fireEvent.click(copyButtons[0]);
    await waitFor(() => expect(success).toHaveBeenCalledWith('Contact copied'));
    expect(copy).toHaveBeenCalledWith('jamie@example.com');
    expect(screen.getByTestId('audience-member-sidebar')).toHaveAttribute(
      'aria-hidden',
      'true'
    );

    fireEvent.click(copyButtons[1]);
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith('Unable to copy contact details')
    );
    expect(success).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /message/i })).toBeNull();
  });

  it('binds subscriber export to the table immutable profile instead of local member export', async () => {
    const profileId = '11111111-1111-4111-8111-111111111111';
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ rows: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <DashboardAudienceTableUnified
        mode='subscribers'
        profileId={profileId}
        view='all'
        rows={[]}
        total={1}
        subscriberCount={1}
        sort='createdAt'
        direction='desc'
        onSortChange={() => undefined}
        onViewChange={() => undefined}
        onFiltersChange={() => undefined}
        filters={DEFAULT_AUDIENCE_FILTERS}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Export data to CSV file' })
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/dashboard/audience/subscribers',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ profileId }),
        })
      )
    );
  });
  it('renders the workspace empty state as the shared focal card', () => {
    renderWithProviders(
      <DashboardAudienceTableUnified
        mode='members'
        view='all'
        rows={[]}
        total={0}
        sort='lastSeen'
        direction='desc'
        onSortChange={() => undefined}
        onViewChange={() => undefined}
        onFiltersChange={() => undefined}
        filters={DEFAULT_AUDIENCE_FILTERS}
        subscriberCount={0}
      />
    );

    expect(document.querySelector('[data-empty-state-card]')).toBeNull();
    const content = document.querySelector(
      '[data-empty-state-content="workspace"]'
    );
    expect(content).not.toBeNull();
    expect(content).toHaveClass('text-left');
    expect(content).not.toHaveClass('border-subtle', 'bg-surface-0');
  });

  it('renders the empty members view', () => {
    renderWithProviders(
      <DashboardAudienceTableUnified
        mode='members'
        view='all'
        rows={[]}
        total={0}
        sort='lastSeen'
        direction='desc'
        onSortChange={() => undefined}
        onViewChange={() => undefined}
        onFiltersChange={() => undefined}
        filters={DEFAULT_AUDIENCE_FILTERS}
        subscriberCount={0}
      />
    );

    expect(screen.getByTestId('dashboard-audience-table')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Audience', hidden: true })
    ).toBeInTheDocument();
    expect(screen.getAllByText('Grow Your Audience').length).toBeGreaterThan(0);
    expect(
      screen.getByText('Track visitors and grow your audience')
    ).toHaveClass('sr-only');
    expect(
      screen.getAllByRole('link', { name: 'Open Profile Settings' })[0]
    ).toHaveAttribute('href', '/app/settings/profile');
    const headerLabels = screen
      .getAllByRole('columnheader')
      .map(header => header.textContent?.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    expect(headerLabels).toEqual(
      expect.arrayContaining([
        'Name',
        'City',
        'Alerts',
        'Activity',
        'Last Seen',
        'Action',
      ])
    );
    expect(
      screen.queryByRole('columnheader', { name: /\bfans?\b/i })
    ).toBeNull();
  });

  it('has no accessibility violations in the empty and populated views', async () => {
    const props = {
      mode: 'members',
      view: 'all',
      sort: 'lastSeen',
      direction: 'desc',
      onSortChange: () => undefined,
      onViewChange: () => undefined,
      onFiltersChange: () => undefined,
      filters: DEFAULT_AUDIENCE_FILTERS,
      subscriberCount: 0,
    } as const;
    const empty = renderWithProviders(
      <DashboardAudienceTableUnified {...props} rows={[]} total={0} />
    );
    await expectNoA11yViolations(empty.container);
    empty.unmount();
    const populated = renderWithProviders(
      <DashboardAudienceTableUnified
        {...props}
        rows={[
          {
            id: 'm-a11y',
            type: 'email',
            displayName: 'ليلى الحسن',
            locationLabel: '',
            geoCity: null,
            geoCountry: null,
            visits: 1,
            engagementScore: 50,
            intentLevel: 'medium',
            latestActions: [],
            referrerHistory: [],
            utmParams: {},
            email: 'layla@example.com',
            emailVisibleToArtist: true,
            phone: null,
            spotifyConnected: false,
            purchaseCount: 0,
            tipAmountTotalCents: 0,
            tipCount: 0,
            tags: [],
            deviceType: null,
            lastSeenAt: null,
          },
        ]}
        total={1}
      />
    );
    await expectNoA11yViolations(populated.container);
  });

  it('renders and virtualizes members on the 40px primary row with a face', () => {
    const virtualization = vi.spyOn(
      tableVirtualization,
      'useTableVirtualization'
    );
    const member: AudienceMember = {
      id: 'm1',
      type: 'email',
      displayName: 'Maya Okafor',
      locationLabel: '',
      geoCity: null,
      geoCountry: null,
      visits: 1,
      engagementScore: 50,
      intentLevel: 'medium',
      latestActions: [],
      referrerHistory: [],
      utmParams: {},
      email: 'maya@example.com',
      emailVisibleToArtist: true,
      phone: null,
      spotifyConnected: false,
      purchaseCount: 0,
      tipAmountTotalCents: 0,
      tipCount: 0,
      tags: [],
      deviceType: null,
      lastSeenAt: null,
    };
    renderWithProviders(
      <DashboardAudienceTableUnified
        mode='members'
        view='all'
        rows={[member]}
        total={1}
        sort='lastSeen'
        direction='desc'
        onSortChange={() => undefined}
        onViewChange={() => undefined}
        onFiltersChange={() => undefined}
        filters={DEFAULT_AUDIENCE_FILTERS}
        subscriberCount={0}
      />
    );

    const table = document.querySelector('table');
    expect(table).toHaveAttribute('data-table-row-mode', 'compact');
    expect(table?.style.getPropertyValue('--table-row-height')).toBe('40px');
    expect(table?.style.getPropertyValue('--table-cell-content-height')).toBe(
      '32px'
    );
    expect(virtualization).toHaveBeenCalledWith(
      expect.objectContaining({ estimatedRowHeight: 40, enabled: true })
    );
    const person = document.querySelector('table [data-table-person-cell]');
    expect(person).toHaveTextContent('Maya Okaformaya@example.com');
    expect(
      person?.querySelector('[data-slot="app-avatar-frame"]')
    ).toHaveAttribute('data-size', 'sm');
    // x selects the focused row and raises the bulk bar over the toolbar.
    const bulkBar = () =>
      document.querySelector('[data-state][aria-hidden]') as HTMLElement;
    expect(bulkBar()).toHaveAttribute('data-state', 'hidden');
    const row = person?.closest('tr') as HTMLElement;
    expect(row).toHaveClass('system-b-table-row-height');
    fireEvent.keyDown(row, { key: 'x' });
    expect(bulkBar()).toHaveAttribute('data-state', 'visible');
    expect(row).toHaveAttribute('aria-selected', 'true');
  });

  it('never renders contact details for a member who has not shared with the artist', () => {
    const member = {
      id: 'm2',
      type: 'email',
      displayName: 'Level One',
      locationLabel: '',
      geoCity: null,
      geoCountry: null,
      visits: 1,
      engagementScore: 10,
      intentLevel: 'low',
      latestActions: [],
      referrerHistory: [],
      utmParams: {},
      // Server redaction already nulls these; a stray value must still not render.
      email: 'level1@example.com',
      emailVisibleToArtist: false,
      phone: '+15550000001',
      spotifyConnected: false,
      purchaseCount: 0,
      tipAmountTotalCents: 0,
      tipCount: 0,
      tags: [],
      deviceType: null,
      lastSeenAt: null,
    } as AudienceMember;
    renderWithProviders(
      <DashboardAudienceTableUnified
        mode='members'
        view='all'
        rows={[member]}
        total={1}
        sort='lastSeen'
        direction='desc'
        onSortChange={() => undefined}
        onViewChange={() => undefined}
        onFiltersChange={() => undefined}
        filters={DEFAULT_AUDIENCE_FILTERS}
        subscriberCount={0}
      />
    );

    const text = document.body.textContent ?? '';
    expect(text).toContain('Level One');
    expect(text).not.toContain('level1@example.com');
    expect(text).not.toContain('+15550000001');
    expect(text).not.toContain('••• 0001');
  });

  it('keeps the analytics rail out of the first-load bundle', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/features/dashboard/organisms/dashboard-audience-table/DashboardAudienceTableUnified.tsx'
      ),
      'utf8'
    );
    // /demo/audience has a first-load JS budget; the rail renders only when
    // its panel opens, so it comes through the next/dynamic wrapper.
    expect(source).toContain(
      "from '@/features/dashboard/organisms/analytics-sidebar-lazy'"
    );
    expect(source).not.toContain(
      "from '@/features/dashboard/organisms/AnalyticsSidebar'"
    );
  });
});
