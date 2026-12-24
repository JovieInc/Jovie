import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SidebarOPresenceAccountFooter } from './SidebarOPresenceAccountFooter';

describe('SidebarOPresenceAccountFooter', () => {
  it('renders one account button and no separate logo link (Tim, Dec 24)', async () => {
    const { container } = render(
      <SidebarOPresenceAccountFooter
        footerRef={{ current: null }}
        visiblePlayer={null}
        account={
          <button type='button' aria-label='Open user menu'>
            Account
          </button>
        }
        statusLabel=''
      />
    );

    expect(document.querySelector('[data-sidebar-footer-row]')).not.toBeNull();
    expect(
      screen.getByRole('button', { name: 'Open user menu' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    await expectNoA11yViolations(container);
  });
});
