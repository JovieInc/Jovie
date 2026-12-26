import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { RightDrawer } from './RightDrawer';

// The full focus, Escape and motion suite lives in
// tests/components/organisms/RightDrawer.interaction.test.tsx.
const mockUseBreakpointDown = vi.fn();
vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpointDown: (...args: unknown[]) => mockUseBreakpointDown(...args),
}));

function Rails({
  firstOpen,
  secondOpen,
}: {
  readonly firstOpen: boolean;
  readonly secondOpen: boolean;
}) {
  return (
    <>
      <RightDrawer isOpen={firstOpen} width={320} ariaLabel='First rail'>
        <button type='button'>First rail action</button>
      </RightDrawer>
      <RightDrawer isOpen={secondOpen} width={320} ariaLabel='Second rail'>
        <button type='button'>Second rail action</button>
      </RightDrawer>
    </>
  );
}

function InspectorFixture() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('info');

  return (
    <>
      <button type='button' data-rail-toggle='right'>
        Rail toggle
      </button>
      <button type='button' onClick={() => setOpen(true)}>
        Open first record
      </button>
      <button type='button' onClick={() => setOpen(true)}>
        Open second record
      </button>
      <button type='button'>Outside action</button>
      <RightDrawer
        isOpen={open}
        width={360}
        ariaLabel='Record inspector'
        onKeyDown={event => {
          if (event.key === 'Escape') setOpen(false);
        }}
      >
        {open ? (
          <div role='tablist' aria-label='Inspector views'>
            <button
              type='button'
              role='tab'
              aria-selected={tab === 'info'}
              aria-controls='info-panel'
              onClick={() => setTab('info')}
            >
              Info
            </button>
            <button
              type='button'
              role='tab'
              aria-selected={tab === 'territories'}
              aria-controls='territories-panel'
              onClick={() => setTab('territories')}
            >
              Territories
            </button>
          </div>
        ) : null}
      </RightDrawer>
    </>
  );
}

describe('RightDrawer', () => {
  beforeEach(() => {
    mockUseBreakpointDown.mockReset();
    mockUseBreakpointDown.mockReturnValue(false);
  });

  it('keeps the inspector beside the route at 800px in Electron', () => {
    document.documentElement.dataset.desktopRuntime = 'electron';
    mockUseBreakpointDown.mockImplementation(size => size === 'lg');
    try {
      const { container } = render(
        <RightDrawer isOpen width={320} ariaLabel='Details'>
          Content
        </RightDrawer>
      );
      expect(container).toContainElement(screen.getByLabelText('Details'));
      expect(mockUseBreakpointDown).toHaveBeenLastCalledWith('md');
    } finally {
      delete document.documentElement.dataset.desktopRuntime;
    }
  });

  it('uses the soft shell shadow on desktop and retains the mobile sheet shadow', () => {
    const view = render(
      <RightDrawer isOpen width={360} ariaLabel='Details'>
        Content
      </RightDrawer>
    );
    expect(screen.getByLabelText('Details')).toHaveClass(
      'border-(--app-shell-frame-seam)',
      'shadow-(--app-shell-shadow)'
    );
    mockUseBreakpointDown.mockReturnValue(true);
    view.rerender(
      <RightDrawer isOpen width={360} ariaLabel='Details'>
        Content
      </RightDrawer>
    );
    expect(screen.getByLabelText('Details')).toHaveClass(
      'shadow-(--app-shell-drawer-shadow)'
    );
  });

  it('never sends the mobile portal during hydration, only the in-flow rail', () => {
    // `useBreakpointDown` reports the desktop snapshot for the hydration render,
    // so the client settles the breakpoint by re-rendering inside the same
    // commit. Portaling there swaps the container React is still reconciling
    // against the server HTML and it deletes already-detached nodes with
    // `Cannot read properties of null (reading 'parentNode')` (TIM-253).
    mockUseBreakpointDown.mockReturnValue(true);
    const html = renderToString(
      <RightDrawer isOpen width={360} ariaLabel='Details'>
        Content
      </RightDrawer>
    );
    expect(html).toContain('<aside');
    expect(html).not.toContain('z-sheet');
  });

  it('hands Escape to its keyboard handler while open', async () => {
    const onKeyDown = vi.fn();
    render(
      <RightDrawer
        isOpen
        width={360}
        ariaLabel='Release details'
        onKeyDown={onKeyDown}
      >
        <button type='button'>Edit release</button>
      </RightDrawer>
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(onKeyDown.mock.calls[0][0]).toMatchObject({ key: 'Escape' });
    await expectNoA11yViolations(
      screen.getByRole('complementary', { name: 'Release details' })
    );
  });

  it('ignores Escape once closed', async () => {
    const onKeyDown = vi.fn();
    const { container } = render(
      <RightDrawer
        isOpen={false}
        width={360}
        ariaLabel='Release details'
        onKeyDown={onKeyDown}
      >
        <button type='button'>Edit release</button>
      </RightDrawer>
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onKeyDown).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('becomes the active mobile rail again when it is reopened', async () => {
    mockUseBreakpointDown.mockReturnValue(true);
    const view = render(<Rails firstOpen secondOpen />);
    const first = screen.getByLabelText('First rail');
    const second = screen.getByLabelText('Second rail');

    await waitFor(() => expect(first).toHaveAttribute('aria-hidden', 'true'));
    expect(second).toHaveAttribute('aria-modal', 'true');

    // Closing clears the stale supersession, and reopening claims focus
    // ownership back from the other rail.
    view.rerender(<Rails firstOpen={false} secondOpen />);
    view.rerender(<Rails firstOpen secondOpen />);

    await waitFor(() => expect(first).toHaveAttribute('aria-modal', 'true'));
    expect(first.inert).toBeFalsy();
    expect(second).toHaveAttribute('aria-hidden', 'true');
    expect(second.inert).toBe(true);
    await expectNoA11yViolations(first);
  });

  it('leaves the last rail active when two open rails become mobile together', async () => {
    // Both rails are open on desktop, then the viewport drops below lg in one
    // render. Both start presenting in the same commit and announce
    // themselves; the later announcement must win instead of each rail
    // superseding the other and both going inert.
    const view = render(<Rails firstOpen secondOpen />);
    mockUseBreakpointDown.mockReturnValue(true);
    view.rerender(<Rails firstOpen secondOpen />);

    const first = screen.getByLabelText('First rail');
    const second = screen.getByLabelText('Second rail');
    await waitFor(() => expect(second).toHaveAttribute('aria-modal', 'true'));
    expect(second.inert).toBeFalsy();
    expect(first).toHaveAttribute('aria-hidden', 'true');
    expect(first.inert).toBe(true);
    await expectNoA11yViolations(second);
  });

  it('collapses closed drawer width so the shell grid cannot overflow', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'components/molecules/drawer/RightDrawer.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/<CommonDropdown\b[^>]*\bsize=/);
    expect(source).toMatch(/width: isOpen \? width : 0/);
    expect(source).toMatch(/width: Math\.max\(0, width - 2\)/);
    expect(source).toMatch(/overflow-x-clip/);
  });

  it('returns Escape focus from a tab to the opener of each presentation', async () => {
    const user = userEvent.setup();
    render(<InspectorFixture />);

    for (const name of ['Open first record', 'Open second record']) {
      const opener = screen.getByRole('button', { name });
      opener.focus();
      await user.keyboard('{Enter}');
      const territories = screen.getByRole('tab', { name: 'Territories' });
      await user.click(territories);
      expect(territories).toHaveFocus();
      expect(territories).toHaveAttribute('aria-selected', 'true');
      await user.keyboard('{Escape}');

      expect(screen.getByLabelText('Record inspector')).toHaveAttribute(
        'aria-hidden',
        'true'
      );
      expect(opener).toHaveFocus();
    }
  });

  it('leaves focus on an outside action that already owns it', async () => {
    const user = userEvent.setup();
    render(<InspectorFixture />);
    await user.click(screen.getByRole('button', { name: 'Open first record' }));
    await user.click(screen.getByRole('tab', { name: 'Territories' }));
    const outside = screen.getByRole('button', { name: 'Outside action' });
    await user.click(outside);
    await user.keyboard('{Escape}');

    expect(screen.getByLabelText('Record inspector')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(outside).toHaveFocus();
  });
});
