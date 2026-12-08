import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { HomeSetupComplete } from './HomeSetupComplete';
import { OpportunityInboxEmptyState } from './OpportunityInboxEmptyState';

/** Minimal stand-in for `DashboardHeader` title on Home / Ovie Home. */
function ShellHomeTitle({ children }: { readonly children: ReactNode }) {
  return (
    <header data-testid='shell-home-header'>
      <h1>Home</h1>
      <div data-testid='home-canvas'>{children}</div>
    </header>
  );
}

function expectSingleShellHomeHeading(container: HTMLElement) {
  expect(container.querySelectorAll('h1')).toHaveLength(1);
  expect(
    screen.getByRole('heading', { level: 1, name: 'Home' })
  ).toBeInTheDocument();
  expect(
    screen.queryAllByRole('heading', { level: 1, name: 'Home' })
  ).toHaveLength(1);
}

describe('Home / Ovie Home canvas heading IA', () => {
  it('keeps one document h1 when setup is complete (shell Home only)', () => {
    const { container } = render(
      <ShellHomeTitle>
        <HomeSetupComplete />
      </ShellHomeTitle>
    );

    expectSingleShellHomeHeading(container);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Plan Your Next Release' })
    ).toBeVisible();
  });

  it('keeps one document h1 when setup is in progress (shell Home only)', () => {
    const { container } = render(
      <ShellHomeTitle>
        <OpportunityInboxEmptyState
          setup={{
            profileComplete: false,
            musicConnected: false,
            linksAdded: false,
          }}
        />
      </ShellHomeTitle>
    );

    expectSingleShellHomeHeading(container);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Make Jovie Yours' })
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Plan Your Next Release' })
    ).toBeVisible();
  });

  it('does not repeat the shell Home title inside the canvas', () => {
    render(
      <ShellHomeTitle>
        <OpportunityInboxEmptyState
          setup={{
            profileComplete: true,
            musicConnected: true,
            linksAdded: true,
          }}
        />
      </ShellHomeTitle>
    );

    const canvas = screen.getByTestId('home-canvas');
    expect(
      within(canvas).queryAllByRole('heading', { name: 'Home' })
    ).toHaveLength(0);
  });
});
