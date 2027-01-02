import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/image', () => ({
  default: ({ alt, src }: { alt: string; src: string }) => (
    <span data-alt={alt} data-src={src} />
  ),
}));

import { SEARCH_STORY } from '@/data/commandPaletteCopy';

import { CommandPaletteLanding } from './CommandPaletteLanding';

describe('CommandPaletteLanding', () => {
  it('renders the live command palette in the hero', async () => {
    const user = userEvent.setup();
    render(<CommandPaletteLanding />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero.tagName).toBe('SECTION');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-stage');
    expect(hero).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/app/(marketing)/product/command-palette/CommandPaletteLanding.tsx'
    );
    expect(hero.closest('.story-search')).toHaveAttribute(
      'data-accent',
      'ultra'
    );

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent(SEARCH_STORY.title);
    expect(heading.closest('.story-words')).not.toBeNull();
    expect(heading.className).not.toMatch(/line-clamp/);
    expect(within(hero).getByText(SEARCH_STORY.support)).toBeVisible();
    const palette = screen.getByTestId('shared-command-palette');
    expect(palette).toBeVisible();
    const panel = hero.querySelector('.story-panel');
    expect(panel).toBeVisible();
    expect(panel).toContainElement(palette);

    await user.type(
      within(hero).getByRole('combobox', { name: 'Command Palette Search' }),
      'pitch'
    );
    await user.click(
      within(hero).getByRole('option', { name: /^Generate pitch/ })
    );
    expect(palette).toHaveAttribute(
      'data-committed-command',
      'generateReleasePitch'
    );

    expect(screen.getAllByRole('combobox')).toHaveLength(3);
    expect(screen.getByDisplayValue('Night F')).toBeVisible();
    expect(screen.getByText('Night Ferry')).toBeVisible();
    expect(screen.getByDisplayValue('Generate')).toBeVisible();
    const links = screen.getAllByRole('link', { name: 'Claim your profile' });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/start');
  });
});
