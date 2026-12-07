import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OnboardingShellStatus } from './OnboardingShell';

// JOV-7973: the /start shell pane must clip without owning a programmatically
// scrollable box. overflow:hidden stays scrollable, so a journey scrollIntoView
// can leave the whole route (profile rail included) shifted under the clip —
// the golden-path preview badge then reads a stable viewport ratio 0.8125 that
// keyboard End/Home on the rail can never undo.
describe('OnboardingShell route pane (JOV-7973)', () => {
  it('clips the shell content pane instead of owning a scroll box', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/features/onboarding/OnboardingShell.tsx'
      ),
      'utf8'
    );

    expect(source).toContain("contentClassName='overflow-clip!'");
    expect(source).not.toContain("contentClassName='overflow-hidden!'");
  });
});

describe('OnboardingShellStatus (2026-10-31 golden-path walk)', () => {
  it('shows the status in words, never a bare skeleton bar', () => {
    render(
      <OnboardingShellStatus
        kind='status'
        message='Saving this conversation to your account…'
        visible
      />
    );
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(
      'Saving this conversation to your account…'
    );
    expect(status.querySelector('.sr-only')).toBeNull();
  });
});
