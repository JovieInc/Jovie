import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MoneyVisibilityProvider } from '@/lib/workspace-lock/money-visibility';
import { EarningsTab } from './EarningsTab';

const queryState = vi.hoisted(() => ({
  loading: false,
  empty: false,
  error: false,
  zero: false,
  withTipper: false,
  refetch: vi.fn(),
}));
const tableProps = vi.hoisted(() => ({
  last: null as null | Record<string, unknown>,
}));

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => <img alt='' {...props} />,
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({
    selectedProfile: {
      id: 'paper',
      isPublic: true,
      usernameNormalized: 'artist',
      username: 'artist',
    },
  }),
}));

vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({ success: vi.fn(), error: vi.fn() }),
}));

vi.mock('@/hooks/useClipboard', () => ({
  useClipboard: () => ({ copy: vi.fn(), isSuccess: false }),
}));

vi.mock('@/lib/utils/qr-code', () => ({
  generateQrCodeDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,x'),
  generateQrCodeSvg: vi.fn().mockResolvedValue('<svg />'),
  qrCodeDataUrlToBlob: vi.fn(),
}));

vi.mock('@/components/organisms/table', () => ({
  UnifiedTable: (props: Record<string, unknown>) => {
    tableProps.last = props;
    return (
      <div data-testid='tippers-table'>
        {props.emptyState as React.ReactNode}
      </div>
    );
  },
  TableEmptyState: ({
    heading,
    description,
  }: {
    readonly heading: string;
    readonly description?: string;
  }) => (
    <div data-testid='tippers-empty-state'>
      <h3>{heading}</h3>
      <p>{description}</p>
    </div>
  ),
}));

vi.mock('@/components/molecules/drawer', () => ({
  DrawerButton: ({ children }: { readonly children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

vi.mock('@/lib/queries', async importOriginal => {
  const mod = await importOriginal<typeof import('@/lib/queries')>();
  return {
    ...mod,
    useEarningsQuery: () => ({
      isLoading: queryState.loading,
      isError: queryState.error,
      isFetching: false,
      dataUpdatedAt: new Date(2026, 11, 23, 16, 5).getTime(),
      refetch: queryState.refetch,
      data: queryState.empty
        ? undefined
        : {
            stats: queryState.zero
              ? { totalRevenueCents: 0, totalTips: 0, averageTipCents: 0 }
              : {
                  totalRevenueCents: 12345,
                  totalTips: 7,
                  averageTipCents: 1764,
                  totalTippers: 5,
                },
            tippers: queryState.withTipper
              ? [
                  {
                    id: 'tip-1',
                    tipperName: 'Ada',
                    contactEmail: null,
                    amountCents: 500,
                    createdAt: '2026-12-20T00:00:00.000Z',
                  },
                ]
              : [],
          },
    }),
  };
});

function renderTab({ moneyHidden = false }: { moneyHidden?: boolean } = {}) {
  return render(
    <MoneyVisibilityProvider hidden={moneyHidden}>
      <EarningsTab />
    </MoneyVisibilityProvider>
  );
}

describe('EarningsTab', () => {
  beforeEach(() => {
    queryState.loading = false;
    queryState.empty = false;
    queryState.error = false;
    queryState.zero = false;
    queryState.withTipper = false;
    queryState.refetch.mockReset();
  });

  it('renders money stat values when money visibility is on', () => {
    renderTab();
    expect(screen.getByText('Total Revenue')).toBeTruthy();
    expect(screen.getByText('$123.45')).toBeTruthy();
  });

  it('redacts money stat values when money visibility is hidden', () => {
    renderTab({ moneyHidden: true });
    expect(screen.queryByText('$123.45')).toBeNull();
    expect(screen.getAllByText('•••').length).toBeGreaterThan(0);
    expect(screen.getByText('7')).toBeTruthy();
  });

  it('uses three compact loading cards before stats arrive', () => {
    queryState.loading = true;
    const { container } = renderTab();
    expect(screen.queryByText('Total Revenue')).toBeNull();
    expect(container.querySelectorAll('[aria-hidden="true"].p-3')).toHaveLength(
      3
    );
  });

  it('says what the empty tippers table is for in one line', () => {
    renderTab();

    const empty = screen.getByTestId('tippers-empty-state');
    expect(empty).toHaveTextContent('No Tips Yet');
    expect(empty).toHaveTextContent(
      'Fans who tip you through your profile show up here.'
    );
  });

  it('retains zero fallbacks when earnings stats are absent', () => {
    queryState.empty = true;
    renderTab();
    expect(screen.getAllByText('$0.00')).toHaveLength(2);
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getAllByRole('term')).toHaveLength(3);
  });

  it('hands tippers to the shared table in the compact people row', () => {
    queryState.withTipper = true;
    renderTab();
    expect(screen.getByTestId('tippers-table')).toBeInTheDocument();
    expect(tableProps.last?.rowMode).toBe('compact');
    expect(tableProps.last?.caption).toBe('Tips');
  });

  it('shows the error state with a retry, and no figures, when earnings fail to load', () => {
    queryState.empty = true;
    queryState.error = true;
    renderTab();

    expect(screen.getByTestId('earnings-error')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Your earnings didn’t load' })
    ).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('No Tips Yet')).toBeNull();
    expect(screen.queryByText('Total Revenue')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(queryState.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the last figures, marked with their time, when a refresh fails', () => {
    queryState.error = true;
    renderTab();

    expect(screen.getByText('$123.45')).toBeInTheDocument();
    expect(screen.getByTestId('earnings-stale')).toHaveTextContent(
      'Couldn’t refresh. Showing figures from 4:05 PM.'
    );
    expect(screen.queryByTestId('earnings-error')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(queryState.refetch).toHaveBeenCalledTimes(1);
  });

  it('still shows zero totals and the empty message for a real empty account', () => {
    queryState.zero = true;
    renderTab();

    expect(screen.getAllByText('$0.00')).toHaveLength(2);
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByTestId('tippers-empty-state')).toHaveTextContent(
      'No Tips Yet'
    );
    expect(screen.queryByTestId('earnings-error')).toBeNull();
    expect(screen.queryByTestId('earnings-stale')).toBeNull();
  });

  it('centres the empty message in the card instead of inside the wide table', () => {
    queryState.zero = true;
    renderTab();

    expect(screen.queryByTestId('tippers-table')).toBeNull();
    expect(screen.getByTestId('tippers-empty-state')).toBeInTheDocument();
  });

  it('backs the QR preview with the on-media token rather than raw white', () => {
    const { container } = renderTab();
    expect(document.querySelector('.skeleton')).toBeInTheDocument();
    expect(container.querySelector('.bg-white')).toBeNull();
    expect(container.querySelectorAll('.bg-on-media').length).toBeGreaterThan(
      0
    );
  });
});
