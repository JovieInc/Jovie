import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Link from 'next/link';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SidebarChatAction } from './SidebarChatAction';

describe('SidebarChatAction', () => {
  it('discloses history from the keyboard and returns focus on Escape', async () => {
    const activate = vi.fn();
    render(
      <SidebarChatAction
        current={false}
        pending={false}
        recentChats={<Link href='/app/chat/example'>Release notes</Link>}
        onActivate={activate}
      />
    );
    const chat = screen.getByRole('link', { name: 'Chat' });
    chat.focus();
    fireEvent.keyDown(chat, { key: 'ArrowRight' });
    const dialog = await screen.findByRole('dialog', { name: 'Recent Chats' });
    expect(chat).toHaveAttribute('aria-controls', dialog.id);
    await waitFor(() => expect(dialog).toHaveFocus());
    expect(activate).not.toHaveBeenCalled();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(chat).toHaveFocus();
  });

  it('keeps click activation on the composer link even after pointer disclosure', async () => {
    const activate = vi.fn(event => event.preventDefault());
    render(
      <SidebarChatAction
        current={false}
        pending={false}
        recentChats={<Link href='/app/chat/example'>Release notes</Link>}
        onActivate={activate}
      />
    );
    const chat = screen.getByRole('link', { name: 'Chat' });
    fireEvent.pointerOver(chat, { pointerType: 'mouse' });
    const dialog = await screen.findByRole('dialog', { name: 'Recent Chats' });
    expect(screen.getByRole('link', { name: 'Release notes' })).toBeVisible();
    fireEvent.click(chat);
    expect(activate).toHaveBeenCalledOnce();
    expect(chat).toHaveAttribute('href', '/app/chat');
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('keeps a plain Chat link when another surface owns history', () => {
    render(
      <SidebarChatAction
        current
        pending={false}
        recentChats={null}
        onActivate={vi.fn()}
      />
    );
    const chat = screen.getByRole('link', { name: 'Chat' });
    // The collapsed rail hides the visible label.
    expect(chat).toHaveAttribute('aria-label', 'Chat');
    fireEvent.pointerOver(chat, { pointerType: 'mouse' });
    expect(fireEvent.keyDown(chat, { key: 'ArrowRight' })).toBe(true);
    expect(
      screen.queryByText('Press Right Arrow for recent chats.')
    ).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Recent Chats' })).toBeNull();
  });

  it('keeps pending navigation distinct from the current page', () => {
    render(
      <SidebarChatAction
        current={false}
        pending
        recentChats={null}
        onActivate={vi.fn()}
      />
    );
    const chat = screen.getByRole('link', { name: 'Chat' });
    expect(chat).toHaveAttribute('aria-busy', 'true');
    expect(chat).toHaveAttribute('data-navigation-pending', 'true');
    expect(chat).not.toHaveAttribute('aria-current');
  });

  it('uses the shared active nav pill when Chat is current', () => {
    render(
      <SidebarChatAction
        current
        pending={false}
        recentChats={null}
        onActivate={vi.fn()}
      />
    );
    const chat = screen.getByRole('link', { name: 'Chat' });
    expect(chat.className).toContain('bg-sidebar-accent-active');
    expect(chat.className).toContain('shadow-(--sidebar-active-glow)');
    expect(chat.className).not.toMatch(/sidebar-pen-chat\[aria-current/);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <SidebarChatAction
        current
        pending={false}
        recentChats={<Link href='/app/chat/example'>Release notes</Link>}
        onActivate={vi.fn()}
      />
    );
    await expectNoA11yViolations(container);
  });
});
