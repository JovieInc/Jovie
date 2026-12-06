import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminCostsPage from './page';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  read: vi.fn(),
  costs: vi.fn(),
  refreshed: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('@/lib/admin/page-access', () => ({
  requireCurrentAdminPageAccess: mocks.access,
}));
vi.mock('@/lib/admin/costs', () => ({
  getAdminCosts: mocks.costs,
  getCostsLastRefreshedAt: mocks.refreshed,
}));
vi.mock('@/lib/ovie/mcp/postgres-backend', () => ({
  postgresRecordBackend: () => ({ get: mocks.read }),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));
vi.mock('./CostsTable', () => ({
  CostsTable: () => <div>Manual costs table</div>,
}));

describe('Ovie Costs', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.access.mockResolvedValue(undefined);
    mocks.read.mockResolvedValue(null);
    mocks.costs.mockResolvedValue([]);
    mocks.refreshed.mockResolvedValue(null);
  });

  it('requires admin access before reading company data', async () => {
    mocks.access.mockRejectedValue(new Error('Access denied'));

    await expect(AdminCostsPage()).rejects.toThrow('Access denied');
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.costs).not.toHaveBeenCalled();
  });

  it('reads the versioned ledger alongside the manual records', async () => {
    render(await AdminCostsPage());

    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(
      'ovie:finance:burn-ledger:v1'
    );
    expect(
      screen.getByText('Awaiting company burn readings.')
    ).toBeInTheDocument();
    expect(screen.getByText('Manual costs table')).toBeInTheDocument();
  });

  it('keeps manual records available and logs a fixed error when the ledger read fails', async () => {
    mocks.read.mockRejectedValue(new Error('Storage read failed'));

    render(await AdminCostsPage());

    expect(
      screen.getByText('Awaiting company burn readings.')
    ).toBeInTheDocument();
    expect(screen.getByText('Manual costs table')).toBeInTheDocument();
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
      'Company burn ledger read failed',
      new Error('Ledger unavailable'),
      { route: 'admin/costs' }
    );
  });
});
