import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  HeroNotifyAction,
  HeroPlayAction,
  HeroShareAction,
} from './ProfileHeroChrome';

describe('ProfileHeroChrome', () => {
  it('names the share button for the artist and reports the copied state', () => {
    const onShare = vi.fn();
    const { rerender } = render(
      <HeroShareAction
        artistName='Ada Vale'
        shareSuccess={false}
        onShare={onShare}
      />
    );

    expect(
      screen.getByRole('button', { name: "Share Ada Vale's profile" })
    ).toBeInTheDocument();

    rerender(
      <HeroShareAction
        artistName='Ada Vale'
        shareSuccess={true}
        onShare={onShare}
      />
    );

    expect(
      screen.getByRole('button', { name: "Copied Ada Vale's profile link" })
    ).toBeInTheDocument();
  });

  it('fires the share, notify and play handlers', async () => {
    const user = userEvent.setup();
    const onShare = vi.fn();
    const onBellClick = vi.fn();
    const onPlayClick = vi.fn();

    render(
      <>
        <HeroShareAction
          artistName='Ada Vale'
          shareSuccess={false}
          onShare={onShare}
        />
        <HeroNotifyAction artistName='Ada Vale' onBellClick={onBellClick} />
        <HeroPlayAction artistName='Ada Vale' onPlayClick={onPlayClick} />
      </>
    );

    await user.click(
      screen.getByRole('button', { name: "Share Ada Vale's profile" })
    );
    await user.click(
      screen.getByRole('button', {
        name: 'Notify — Manage alerts for Ada Vale',
      })
    );
    await user.click(
      screen.getByRole('button', { name: 'Play — Listen to Ada Vale' })
    );

    expect(onShare).toHaveBeenCalledOnce();
    expect(onBellClick).toHaveBeenCalledOnce();
    expect(onPlayClick).toHaveBeenCalledOnce();
  });
});
