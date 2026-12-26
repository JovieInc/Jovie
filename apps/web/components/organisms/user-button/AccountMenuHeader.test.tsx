import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  ACCOUNT_MENU_HEADER_ROW_CLASS,
  AccountMenuHeader,
  type AccountMenuHeaderProps,
} from './AccountMenuHeader';

const BASE: AccountMenuHeaderProps = {
  displayName: 'Adele Adkins',
  userInitials: 'AA',
  userImageUrl: undefined,
  formattedUsername: '@adele',
  planName: 'Jovie Pro',
};

function renderHeader(props: Partial<AccountMenuHeaderProps> = {}) {
  return render(
    <div className={ACCOUNT_MENU_HEADER_ROW_CLASS}>
      <AccountMenuHeader {...BASE} {...props} />
    </div>
  );
}

describe('AccountMenuHeader', () => {
  it('shows the handle and plan together below the name', async () => {
    const { container } = renderHeader();
    expect(container.querySelector('[data-size="lg"]')).toHaveStyle({
      width: '32px',
      height: '32px',
    });
    expect(screen.getByText('Adele Adkins')).toHaveClass(
      'truncate',
      'font-semibold'
    );
    expect(screen.getByText('@adele · Jovie Pro')).toHaveAttribute(
      'title',
      '@adele · Jovie Pro'
    );
    await expectNoA11yViolations(container);
  });
  it('keeps the plan alone without a handle', () => {
    renderHeader({ formattedUsername: null, planName: 'Free' });
    expect(screen.getByText('Free')).toBeInTheDocument();
  });
  it('keeps the handle alone while billing loads', () => {
    renderHeader({ planName: null });
    expect(screen.getByText('@adele')).toBeInTheDocument();
  });
});
