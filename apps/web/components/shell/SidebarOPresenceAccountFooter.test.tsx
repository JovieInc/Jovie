import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  SIDEBAR_O_PRESENCE_TEST_ID,
  SidebarOPresenceAccountFooter,
} from './SidebarOPresenceAccountFooter';

describe('SidebarOPresenceAccountFooter', () => {
  it('renders the O glyph row and account trigger on the shell seam', async () => {
    const { container } = render(
      <SidebarOPresenceAccountFooter
        footerRef={{ current: null }}
        href='/app/chat'
        glyph={
          <span data-o-glyph='' className='sidebar-o-glyph flex justify-center'>
            <BrandLogo
              size='compact'
              className='size-(--app-shell-sidebar-icon-size)'
              variant='jovie'
              rounded
              aria-hidden
            />
          </span>
        }
        visiblePlayer={null}
        account={
          <button type='button' aria-label='Open user menu'>
            Account
          </button>
        }
        statusLabel=''
      />
    );

    expect(screen.getByTestId(SIDEBAR_O_PRESENCE_TEST_ID)).toHaveAttribute(
      'data-sidebar-footer-row',
      ''
    );
    expect(screen.getByRole('link', { name: 'Open Chat' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
