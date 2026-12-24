import { render, screen } from '@testing-library/react';
import { createRef, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { SidebarOPlayer } from './SidebarOPresence';
import { SidebarOPresencePenAccount } from './SidebarOPresencePenAccount';

// Outside a build, `next/dynamic` is the Pages Router loader, which never
// suspends. The app build aliases it to this one, which does.
vi.mock('next/dynamic', async () => {
  const appDynamic = await import('next/dist/shared/lib/app-dynamic');
  const loader = appDynamic.default as unknown as { default?: unknown };
  return { default: loader.default ?? loader };
});

describe('SidebarOPresencePenAccount', () => {
  it('renders the footer account rail seam rows', async () => {
    const { container } = render(
      <SidebarOPresencePenAccount
        footerRef={createRef()}
        mark={null}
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
    expect(
      screen.getByRole('button', { name: 'Open user menu' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Chat' })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('keeps the open page visible while the mini player loads', async () => {
    const footer = (player: SidebarOPlayer | undefined) => (
      <Suspense fallback={<p>Loading workspace</p>}>
        <SidebarOPresencePenAccount
          footerRef={createRef()}
          mark={null}
          visiblePlayer={player}
          collapsed={false}
          inert={false}
          revealed={false}
          showUpdate={false}
          painted={null}
          account={() => null}
        />
        <p>Open page</p>
      </Suspense>
    );
    const { rerender } = render(footer(undefined));
    rerender(
      footer({
        title: 'Walked Away',
        artist: 'Tim White',
        isPlaying: true,
        onToggle: vi.fn(),
        onExpand: vi.fn(),
      })
    );

    expect(screen.getByText('Open page')).toBeVisible();
    expect(screen.queryByText('Loading workspace')).toBeNull();
    expect(screen.queryByText('Walked Away')).toBeNull();

    expect(await screen.findByText('Walked Away')).toBeInTheDocument();
    expect(screen.getByText('Open page')).toBeVisible();
  });
});
