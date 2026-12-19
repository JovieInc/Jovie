import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/app/contacts',
  useSearchParams: () => new URLSearchParams(),
}));

import { resolveContactsWorkspaceTab } from '@/app/app/(shell)/contacts/contacts-workspace';
import { AudienceTableLoadingShell } from '@/features/dashboard/organisms/dashboard-audience-table/AudienceTableLoadingShell';

const WEB_ROOT = join(__dirname, '../../..');

describe('Audience workspace evals on the Contacts page', () => {
  it('resolves the Audience tab from the shipped contacts workspace helper', () => {
    expect(resolveContactsWorkspaceTab('audience')).toBe('audience');
  });

  it('renders the shipped Audience loading shell instead of a blank workspace', () => {
    render(<AudienceTableLoadingShell />);

    expect(screen.getByTestId('dashboard-audience-loading')).toBeVisible();
    expect(screen.getByLabelText('Loading Audience')).toBeVisible();
    expect(
      screen.getByRole('tablist', { name: 'Audience Workspace' })
    ).toBeVisible();
    // Primary 40px rows retain the people-row face skeleton (JOV-14412).
    const table = document.querySelector(
      'table[data-table-row-mode="compact"]'
    );
    expect(table).not.toBeNull();
    expect(table?.querySelector('tbody tr')).toHaveStyle({ height: '40px' });
    expect(
      document.querySelector('.system-b-table-skeleton-person-face')
    ).not.toBeNull();
  });

  it('keeps the Contacts page Audience tab on the shared audience client', () => {
    const page = readFileSync(
      join(WEB_ROOT, 'app/app/(shell)/contacts/page.tsx'),
      'utf8'
    );
    expect(page).toContain('LazyDashboardAudienceClient');
    expect(page).toContain('AudienceTableLoadingShell');
    const navigation = readFileSync(
      join(WEB_ROOT, 'lib/audience/workspace-navigation.ts'),
      'utf8'
    );
    expect(navigation).toContain("tab', 'audience'");
  });
});
