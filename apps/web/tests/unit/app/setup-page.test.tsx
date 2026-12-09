import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SetupShellCanvas } from '@/app/app/(shell)/setup/SetupShellCanvas';

describe('/app/setup shell canvas', () => {
  it('renders the guided setup placeholder on the living canvas', () => {
    render(<SetupShellCanvas />);

    expect(screen.getByTestId('setup-shell-canvas')).toBeInTheDocument();
    expect(screen.getByText('Set up your profile')).toBeInTheDocument();
    expect(
      screen
        .getByTestId('setup-shell-canvas')
        .querySelector('[data-empty-state-presentation="quiet"]')
    ).not.toBeNull();
  });

  it('mounts SetupShellCanvas from the setup route page', async () => {
    const { default: SetupPage } = await import('@/app/app/(shell)/setup/page');

    const tree = SetupPage();

    render(tree);

    expect(screen.getByTestId('setup-shell-canvas')).toBeInTheDocument();
  });
});
