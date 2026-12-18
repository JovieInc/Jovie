import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_SHELL_KIND } from '@/lib/auth/auth-shell-layout-contract';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AuthModalShell } from './AuthModalShell';

const router = vi.hoisted(() => ({ back: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: router.back }),
}));

describe('AuthModalShell', () => {
  beforeEach(() => {
    router.back.mockReset();
  });

  it('presents the intercepted auth surface as a labelled modal dialog', () => {
    render(
      <AuthModalShell ariaLabel='Create your Jovie account'>
        <div>Modal auth form</div>
      </AuthModalShell>
    );

    const dialog = screen.getByRole('dialog', {
      name: 'Create your Jovie account',
    });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute(
      'data-auth-shell-kind',
      AUTH_SHELL_KIND.interceptedModal
    );
    expect(screen.getByText('Modal auth form')).toBeInTheDocument();
  });

  it('dismisses the intercepted route on Escape', () => {
    render(
      <AuthModalShell>
        <div>body</div>
      </AuthModalShell>
    );

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(router.back).toHaveBeenCalled();
  });

  it('dismisses the intercepted route from the backdrop', () => {
    render(
      <AuthModalShell>
        <div>body</div>
      </AuthModalShell>
    );

    fireEvent.mouseDown(document.querySelector('[data-modal-backdrop]')!);

    expect(router.back).toHaveBeenCalled();
  });

  it('has no a11y violations with a status row', async () => {
    render(
      <AuthModalShell
        ariaLabel='Create your Jovie account'
        statusRow={<span>Continuing with “Test prompt”</span>}
      >
        <button type='button'>Continue with Google</button>
      </AuthModalShell>
    );

    await expectNoA11yViolations(
      screen.getByRole('dialog', { name: 'Create your Jovie account' })
    );
  });
});
