import { TooltipProvider } from '@jovie/ui';
import {
  act,
  fireEvent,
  render as renderComponent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudienceMember } from '@/types';
import { AudienceTableSubheader } from './AudienceTableSubheader';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/app/contacts',
  useSearchParams: () => new URLSearchParams(),
}));

const { download, success, error } = vi.hoisted(() => ({
  download: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({ success, error }),
}));
vi.mock('@/lib/utils/download', () => ({
  downloadCSVBlob: download,
  generateTimestampedFilename: () => 'export.csv',
}));
vi.mock('./AudienceFilterDropdown', () => ({
  AudienceFilterDropdown: () => null,
}));

const render = (ui: ReactElement) =>
  renderComponent(ui, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <TooltipProvider>{children}</TooltipProvider>
    ),
  });

const profileId = '11111111-1111-4111-8111-111111111111';
const rowId = '22222222-2222-4222-8222-222222222222';
const staleRows = [
  { id: rowId, email: 'unconfirmed@example.com', emailVisibleToArtist: true },
] as AudienceMember[];
const eligible = [
  {
    id: rowId,
    email: 'consented@example.com',
    name: null,
    countryCode: null,
    consentedAt: '2026-10-17T00:00:00.000Z',
  },
];
const fetchMock = vi.fn();
const base = {
  view: 'all' as const,
  onViewChange: vi.fn(),
  filters: { segments: [] },
  onFiltersChange: vi.fn(),
  rows: staleRows,
  selectedIds: new Set([rowId]),
  subscriberCount: 1,
  total: 1,
};
const exportButton = () =>
  screen.getByRole('button', { name: 'Export data to CSV file' });
const response = (rows = eligible) => ({
  ok: true,
  json: async () => ({ rows }),
});
const readBlob = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

function renderSubscribers(
  overrides: Partial<ComponentProps<typeof AudienceTableSubheader>> = {}
) {
  return render(
    <AudienceTableSubheader
      {...base}
      mode='subscribers'
      profileId={profileId}
      {...overrides}
    />
  );
}

describe('audience identity select', () => {
  it('keeps one workspace tab row and a quiet identity select', async () => {
    const user = userEvent.setup();
    const onViewChange = vi.fn();
    render(
      <AudienceTableSubheader
        {...base}
        onViewChange={onViewChange}
        subscriberCount={312}
        total={1204}
        totalAudienceCount={1204}
      />
    );

    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    const toolbar = screen.getByTestId('audience-table-toolbar');
    expect(toolbar).toContainElement(
      screen.getByRole('tablist', { name: 'Audience Workspace' })
    );
    expect(toolbar).toContainElement(exportButton());
    expect(
      screen.queryByRole('button', { name: 'All' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Identified' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Anonymous' })
    ).not.toBeInTheDocument();

    const trigger = screen.getByRole('button', {
      name: 'Identity: All People',
    });
    expect(toolbar).toContainElement(trigger);
    expect(trigger).toHaveTextContent('All People');
    expect(trigger).not.toHaveTextContent('1,204');

    await user.click(trigger);
    const menu = screen.getByRole('menu');
    expect(
      within(menu).getByRole('menuitemradio', { name: 'All People (1,204)' })
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Identified (312)' })
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Anonymous (892)' })
    ).toBeInTheDocument();

    await user.click(
      within(menu).getByRole('menuitemradio', { name: 'Identified (312)' })
    );
    expect(onViewChange).toHaveBeenCalledExactlyOnceWith('identified');
  });

  it('omits identity counts when the count queries were skipped', async () => {
    const user = userEvent.setup();
    render(
      <AudienceTableSubheader
        {...base}
        subscriberCount={null}
        total={null}
        totalAudienceCount={null}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Identity: All People' })
    );
    const labels = screen
      .getAllByRole('menuitemradio')
      .map(item => item.textContent);
    expect(labels).toEqual(['All People', 'Identified', 'Anonymous']);
  });
});

describe('subscriber export preparation', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('revalidates selected subscribers on the server and downloads only its exact CSV', async () => {
    fetchMock.mockResolvedValue(response());
    renderSubscribers();
    fireEvent.click(exportButton());
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download CSV' })
    );
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/dashboard/audience/subscribers',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ profileId, selectedIds: [rowId] }),
      })
    );
    expect(await readBlob(download.mock.calls[0][0])).toBe(
      'Name,Email,Country,Consented At\n,consented@example.com,,2026-10-17T00:00:00.000Z'
    );
  });

  it('does not fall back to loaded subscriber PII when server eligibility or billing fails', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'Export requires a paid entitlement.' }),
    });
    renderSubscribers();
    fireEvent.click(exportButton());
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith('Export requires a paid entitlement.')
    );
    expect(download).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  });

  it('disables subscriber export without an immutable profile binding', () => {
    renderSubscribers({ profileId: undefined });
    expect(exportButton()).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves the existing general audience export without a server request', async () => {
    renderSubscribers({ mode: 'members' });
    fireEvent.click(exportButton());
    fireEvent.click(
      await screen.findByRole('button', { name: 'Download CSV' })
    );
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(await readBlob(download.mock.calls[0][0])).toContain(
      'unconfirmed@example.com'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    {
      failure: 'network',
      reply: () => Promise.reject(new Error('Network unavailable')),
    },
    {
      failure: 'malformed JSON',
      reply: () =>
        Promise.resolve({
          ok: true,
          json: async () => {
            throw new Error('Invalid JSON');
          },
        }),
    },
    {
      failure: 'invalid server row',
      reply: () =>
        Promise.resolve({ ok: true, json: async () => ({ rows: staleRows }) }),
    },
    {
      failure: 'empty eligible list',
      reply: () => Promise.resolve(response([])),
    },
  ])('creates no file for $failure', async ({ reply }) => {
    fetchMock.mockImplementation(reply);
    renderSubscribers();
    fireEvent.click(exportButton());
    await waitFor(() => expect(error).toHaveBeenCalledOnce());
    expect(download).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  });

  it('invalidates a prepared confirmation when the active profile changes', async () => {
    fetchMock.mockResolvedValue(response());
    const { rerender } = renderSubscribers();
    fireEvent.click(exportButton());
    await screen.findByRole('button', { name: 'Download CSV' });
    rerender(
      <AudienceTableSubheader {...base} mode='subscribers' profileId={rowId} />
    );
    expect(
      screen.queryByRole('button', { name: 'Download CSV' })
    ).not.toBeInTheDocument();
    expect(download).not.toHaveBeenCalled();
  });

  it('discards old-profile preparation that resolves after switching profiles', async () => {
    let resolveCheck!: (value: ReturnType<typeof response>) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<ReturnType<typeof response>>(resolve => {
          resolveCheck = resolve;
        })
    );
    const { rerender } = renderSubscribers();
    fireEvent.click(exportButton());
    rerender(
      <AudienceTableSubheader {...base} mode='subscribers' profileId={rowId} />
    );
    await act(async () => resolveCheck(response()));
    expect(
      screen.queryByRole('button', { name: 'Download CSV' })
    ).not.toBeInTheDocument();
    expect(download).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  });
});

it('switches counted saved views without navigating to a second list', () => {
  const onViewChange = vi.fn();
  render(
    <AudienceTableSubheader
      {...base}
      counts={{ all: 5000, identified: 20, contacts: 1, anonymous: 4980 }}
      onViewChange={onViewChange}
    />
  );
  for (const [label, value] of [
    ['Identified 20', 'identified'],
    ['All People 5,000', 'all'],
    ['Contacts 1', 'contacts'],
    ['Anonymous 4,980', 'anonymous'],
  ] as const) {
    const button = screen.getByRole('button', { name: label });
    fireEvent.click(button);
    expect(onViewChange).toHaveBeenLastCalledWith(value);
  }
  expect(screen.queryByRole('link')).toBeNull();
});
