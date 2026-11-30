import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHELL_RAIL_PREVIEW_GRACE_MS } from './rail-motion';
import { useRailPreview } from './useRailPreview';

/**
 * Escape layering for rail preview (JOV-16093). Kept in a companion file so
 * useRailPreview.test.tsx stays under the company size budget.
 */
function Harness({ side }: { readonly side: 'left' | 'right' }) {
  const [pinned, setPinned] = useState(false);
  const { isPreview, isFloating, dismissPreview } = useRailPreview({
    side,
    pinned,
    enabled: true,
  });
  return (
    <>
      <button
        type='button'
        data-testid='trigger'
        data-rail-toggle={side}
        onClick={() => {
          dismissPreview();
          setPinned(v => !v);
        }}
      >
        Toggle
      </button>
      <div
        data-testid='rail'
        data-rail-preview-region={side}
        data-preview={isPreview}
        data-floating={isFloating}
        data-pinned={pinned}
      >
        <button type='button'>Rail action</button>
      </div>
      <button type='button' data-testid='outside'>
        Outside
      </button>
    </>
  );
}

afterEach(() => vi.useRealTimers());

describe.each(['left', 'right'] as const)(
  '%s rail Escape layering',
  side => {
    // Founder report: one Escape both closed the account menu and collapsed
    // the sidebar. Menus often close without preventDefault.
    function openOwnedMenu() {
      const control = screen.getByRole('button', { name: 'Rail action' });
      const menu = document.createElement('div');
      menu.id = 'account-menu';
      menu.setAttribute('role', 'menu');
      menu.dataset.state = 'open';
      const item = document.createElement('button');
      item.textContent = 'Settings';
      menu.append(item);
      document.body.append(menu);
      control.setAttribute('aria-haspopup', 'menu');
      control.setAttribute('aria-expanded', 'true');
      control.setAttribute('aria-controls', menu.id);
      act(() => item.focus());
      const closeOnEscape = (preventDefault: boolean) =>
        document.addEventListener(
          'keydown',
          event => {
            if (preventDefault) event.preventDefault();
            control.setAttribute('aria-expanded', 'false');
            menu.remove();
          },
          { capture: true, once: true }
        );
      return { item, closeOnEscape };
    }

    it.each([
      ['does not preventDefault', false],
      ['prevents default but leaves focus outside the rail', true],
    ])(
      'one Escape closes an owned menu that %s without collapsing the preview',
      async (_label, preventDefault) => {
        vi.useFakeTimers();
        render(<Harness side={side} />);
        const rail = screen.getByTestId('rail');
        const { item, closeOnEscape } = openOwnedMenu();
        expect(rail).toHaveAttribute('data-preview', 'true');
        closeOnEscape(preventDefault);
        fireEvent.keyDown(item, { key: 'Escape' });
        await act(async () => {});
        act(() => vi.advanceTimersByTime(SHELL_RAIL_PREVIEW_GRACE_MS * 2));
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(rail).toHaveAttribute('data-preview', 'true');
        fireEvent.keyDown(document.body, { key: 'Escape' });
        expect(rail).toHaveAttribute('data-preview', 'false');
        expect(rail).toHaveAttribute('data-pinned', 'false');
      }
    );

    it('releases a preview held by a menu Escape on the next outside pointer travel', async () => {
      vi.useFakeTimers();
      render(<Harness side={side} />);
      const rail = screen.getByTestId('rail');
      const { item, closeOnEscape } = openOwnedMenu();
      closeOnEscape(false);
      fireEvent.keyDown(item, { key: 'Escape' });
      await act(async () => {});
      expect(rail).toHaveAttribute('data-preview', 'true');
      fireEvent.pointerMove(screen.getByTestId('outside'), {
        clientX: 400,
        clientY: 300,
      });
      fireEvent.pointerMove(screen.getByTestId('outside'), {
        clientX: 420,
        clientY: 300,
      });
      act(() => vi.advanceTimersByTime(SHELL_RAIL_PREVIEW_GRACE_MS));
      expect(rail).toHaveAttribute('data-preview', 'false');
    });

    it('yields Escape to an open dialog elsewhere on the page', () => {
      render(<Harness side={side} />);
      act(() => screen.getByRole('button', { name: 'Rail action' }).focus());
      const dialog = render(
        <div role='dialog' aria-label='Remove profile' data-state='open' />
      );
      document.addEventListener('keydown', () => dialog.unmount(), {
        capture: true,
        once: true,
      });
      fireEvent.keyDown(screen.getByRole('button', { name: 'Rail action' }), {
        key: 'Escape',
      });
      expect(screen.getByTestId('rail')).toHaveAttribute(
        'data-preview',
        'true'
      );
    });
  }
);
