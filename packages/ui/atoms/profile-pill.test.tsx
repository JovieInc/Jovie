import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test-utils/a11y';

import { ProfilePill } from './profile-pill';

describe('ProfilePill', () => {
  it('renders a 44px hit slot with the face inside it', () => {
    render(
      <ProfilePill shape='card' tone='solid' aria-label='Get updates'>
        Get updates
      </ProfilePill>
    );
    const pill = screen.getByRole('button', { name: 'Get updates' });
    expect(pill).toHaveClass('h-11');
    expect(pill.firstElementChild).toHaveClass('h-7', 'rounded-full');
    expect(pill.querySelector('span')).toHaveClass('h-7');
  });

  it('keeps the compact shape as the control itself', () => {
    render(
      <ProfilePill aria-label='Listen now' tone='glass'>
        Listen now
      </ProfilePill>
    );
    const pill = screen.getByRole('button', { name: 'Listen now' });
    expect(pill).toHaveClass('h-11');
    expect(pill).toHaveClass('profile-glass-pill');
    expect(pill.querySelector('span')).toBeNull();
  });

  it('paints the solid and glass tones differently', () => {
    const { rerender } = render(
      <ProfilePill aria-label='Action'>Action</ProfilePill>
    );
    const solid = screen.getByRole('button', { name: 'Action' });
    expect(solid.className).toContain('bg-btn-primary');
    expect(solid.className).not.toContain('profile-glass-pill');

    rerender(
      <ProfilePill aria-label='Action' tone='glass'>
        Action
      </ProfilePill>
    );
    const glass = screen.getByRole('button', { name: 'Action' });
    expect(glass.className).toContain('profile-glass-pill');
    expect(glass.className).not.toContain('bg-btn-primary');
  });

  it('fires its handler and keeps a visible focus ring', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <ProfilePill onClick={onClick} shape='card'>
        Get updates
      </ProfilePill>
    );
    const pill = screen.getByRole('button');
    expect(pill.className).toContain('focus-visible:outline-none');
    expect(pill.firstElementChild?.className).toContain(
      'group-focus-visible:ring-2'
    );
    await user.tab();
    expect(pill).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('stays axe-clean in both tones', async () => {
    for (const tone of ['solid', 'glass'] as const) {
      const { container, unmount } = render(
        <ProfilePill tone={tone} shape='card'>
          Get updates
        </ProfilePill>
      );
      await expectNoA11yViolations(container);
      unmount();
    }
  });

  it('forwards its ref and forwards disabled state', () => {
    const ref = React.createRef<HTMLButtonElement>();
    render(
      <ProfilePill ref={ref} disabled>
        Disabled
      </ProfilePill>
    );
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
    expect(screen.getByRole('button')).toBeDisabled();
  });
});
