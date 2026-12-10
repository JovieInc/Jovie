import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SidebarOPresencePenAccount } from './SidebarOPresencePenAccount';

describe('SidebarOPresencePenAccount', () => {
  it('renders the footer account rail seam rows', async () => {
    const { container } = render(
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

    expect(document.querySelector('[data-sidebar-footer-row]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Open Chat' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
