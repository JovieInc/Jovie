import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SidebarOPresence } from './SidebarOPresence';

vi.mock('next/link', () => ({
  default: ({
    prefetch: _prefetch,
    ...props
  }: React.ComponentProps<'a'> & { prefetch?: boolean }) => <a {...props} />,
}));

const player = {
  title: 'Never Say A Word',
  artist: 'Tim White',
  isPlaying: true,
  onToggle: vi.fn(),
  onExpand: vi.fn(),
};

describe('SidebarOPresence composer control', () => {
  const composer = (patch = {}) => ({
    open: false,
    controlsId: 'plate',
    attendCount: 0,
    onToggle: vi.fn(),
    ...patch,
  });

  it('is a button named for the composer, not the chat link', () => {
    const props = composer();
    render(<SidebarOPresence composer={props} />);
    expect(screen.queryByRole('link', { name: 'Open Chat' })).toBeNull();
    const button = screen.getByRole('button', { name: 'Open Composer' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', 'plate');
    fireEvent.click(button, { detail: 1 });
    expect(props.onToggle).toHaveBeenCalledWith('pointer');
    fireEvent.click(button, { detail: 0 });
    expect(props.onToggle).toHaveBeenLastCalledWith('keyboard');
  });

  it('reads Close Composer while open and closes on Escape', () => {
    const props = composer({ open: true });
    render(<SidebarOPresence composer={props} />);
    const button = screen.getByRole('button', { name: 'Close Composer' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(props.onToggle).toHaveBeenCalledWith('keyboard');
  });

  it('leans the glyph once per attend bump, rotate only', () => {
    const view = render(
      <SidebarOPresence composer={composer({ attendCount: 0 })} />
    );
    const glyph = () => document.querySelector('.sidebar-o-glyph');
    expect(glyph()).not.toHaveAttribute('data-attending');
    view.rerender(<SidebarOPresence composer={composer({ attendCount: 1 })} />);
    expect(glyph()).toHaveAttribute('data-attending', 'true');
    const css = readFileSync(join(__dirname, 'SidebarOPresence.css'), 'utf8');
    const attend = css.slice(css.indexOf('@keyframes sidebar-o-attend'));
    expect(attend).toMatch(/rotate\(6deg\)/);
    expect(attend.split('@media')[0]).not.toMatch(/translate|scale|opacity/);
  });
});

describe('SidebarOPresence while the page composer holds the O', () => {
  it('shows only a ring button that focuses the page composer, ahead of the floating one', () => {
    const onFocus = vi.fn();
    const onToggle = vi.fn();
    const { container } = render(
      <SidebarOPresence
        pageComposer={{ onFocus }}
        composer={{
          open: false,
          controlsId: 'plate',
          attendCount: 0,
          onToggle,
        }}
      />
    );
    const ring = screen.getByRole('button', { name: 'Focus Composer' });
    expect(ring.querySelector('[data-o-ring]')).not.toBeNull();
    expect(container.querySelector('[data-o-glyph]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open Composer' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open Chat' })).toBeNull();
    fireEvent.click(ring);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe('SidebarOPresence handoff anchor', () => {
  it('marks the mini play button as the handoff source, and only while playing audio', () => {
    const { rerender } = render(<SidebarOPresence />);
    expect(document.querySelector('[data-o-handoff-anchor]')).toBeNull();
    rerender(<SidebarOPresence player={player} />);
    const anchor = document.querySelector('[data-o-handoff-anchor="mini"]');
    expect(anchor).toHaveAccessibleName('Pause Never Say A Word');
  });
});
