import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Page from '@/app/app/(shell)/admin/features/page';

const requireAccess = vi.hoisted(() => vi.fn());
vi.mock('@/lib/admin/page-access', () => ({
  requireCurrentAdminPageAccess: requireAccess,
}));

describe('retired admin feature flags page', () => {
  it('requires admin access and renders the launch policy without controls', async () => {
    render(await Page());

    expect(requireAccess).toHaveBeenCalledOnce();
    expect(screen.getByText(/feature flags are retired/i)).toBeInTheDocument();
    expect(screen.getByText(/ship live or stay in draft/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
