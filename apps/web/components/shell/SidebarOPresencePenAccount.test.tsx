import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { SIDEBAR_O_PRESENCE_TEST_ID } from './SidebarOPresenceAccountFooter';
import { SidebarOPresencePenAccount } from './SidebarOPresencePenAccount';

describe('SidebarOPresencePenAccount', () => {
  it('wraps the footer account rail with the single sidebar O presence root', () => {
    render(
      <SidebarOPresencePenAccount
        footerRef={createRef()}
        href='/app/chat'
        glyph={<BrandLogo size='compact' variant='ov' rounded aria-hidden />}
        visiblePlayer={undefined}
        collapsed={false}
        inert={false}
        revealed={false}
        showUpdate={false}
        painted={null}
        account={() => (
          <button type='button' aria-label='Open user menu'>
            Account
          </button>
        )}
      />
    );

    expect(screen.getByTestId(SIDEBAR_O_PRESENCE_TEST_ID)).toHaveAttribute(
      'data-sidebar-o-presence',
      ''
    );
    expect(screen.getByRole('link', { name: 'Open Chat' })).toBeInTheDocument();
  });
});
