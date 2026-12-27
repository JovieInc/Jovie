import { act, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarDock, type SidebarDockProps } from './SidebarDock';

// Outside a build, `next/dynamic` is the Pages Router loader, which never
// suspends. The app build aliases it to this one, which does.
vi.mock('next/dynamic', async () => {
  const appDynamic = await import('next/dist/shared/lib/app-dynamic');
  const loader = appDynamic.default as unknown as { default?: unknown };
  return { default: loader.default ?? loader };
});

const release = {
  id: '2026-10-15',
  title: 'Your latest releases',
  date: '2026-10-15',
  summary: '',
  url: '/changelog',
  highlights: [],
  dogfood: [],
};

function Shell(props: Partial<SidebarDockProps>) {
  return (
    <Suspense fallback={<p>Loading workspace</p>}>
      <SidebarDock userId='one' {...props} />
      <button type='button'>Open page</button>
    </Suspense>
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('SidebarDock late cards', () => {
  it.each<[string, Partial<SidebarDockProps>, string]>([
    ['whats-new', { release }, 'Your latest releases'],
    [
      'update',
      {
        updateControl: {
          visible: true,
          label: 'Update available',
          urgent: false,
          node: <span>Update control</span>,
        },
      },
      'Update control',
    ],
    [
      'install',
      { install: { onInstall: vi.fn(), onDismiss: vi.fn() } },
      'Install',
    ],
  ])(
    'keeps the open page visible while the %s card loads',
    async (slot, props, text) => {
      const { container, rerender } = render(<Shell />);
      const card = () => container.querySelector(`[data-dock-slot="${slot}"]`);
      rerender(<Shell {...props} />);

      expect(screen.getByText('Open page')).toBeVisible();
      expect(screen.queryByText('Loading workspace')).toBeNull();
      expect(card()).not.toHaveTextContent(text);

      // Flush the actual dynamic import and React commit, even on a cold module cache.
      await act(async () => {
        await vi.dynamicImportSettled();
      });
      expect(card()).toHaveTextContent(text);
      expect(screen.getByText('Open page')).toBeVisible();
    }
  );
});
