import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AuthHandoffSurface } from './AuthHandoffSurface';

describe('AuthHandoffSurface', () => {
  it('leaves the main landmark with the route and names the handoff region', () => {
    render(
      <main>
        <AuthHandoffSurface
          heading='Return to Jovie'
          description='Authentication is complete.'
        >
          <a href='jovie://auth-return'>Return to Jovie</a>
        </AuthHandoffSurface>
      </main>
    );

    expect(screen.getAllByRole('main')).toHaveLength(1);
    const handoff = screen.getByRole('region', { name: 'Return to Jovie' });
    expect(within(handoff).getByRole('heading', { level: 1 })).toBeVisible();
    expect(within(handoff).getByRole('link')).toHaveAttribute(
      'href',
      'jovie://auth-return'
    );
  });

  it('keeps the announced status in the same reserved slot on retry', () => {
    const { rerender } = render(
      <AuthHandoffSurface
        heading='Completing sign-in'
        description='Jovie will open your workspace in a moment.'
        announce
      />
    );
    const status = screen.getByText(
      'Jovie will open your workspace in a moment.'
    );
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveClass('min-h-10');

    rerender(
      <AuthHandoffSurface
        heading='Sign-in did not complete'
        description='Close this window and start sign-in again.'
        announce
      />
    );
    expect(status).toHaveTextContent(
      'Close this window and start sign-in again.'
    );
  });

  it('has no a11y violations as a standalone handoff page', async () => {
    const { container } = render(
      <AuthHandoffSurface
        heading='Return to Jovie'
        description='Authentication is complete.'
      >
        <a href='jovie://auth-return'>Return to Jovie</a>
      </AuthHandoffSurface>
    );
    await expectNoA11yViolations(container);
  });
});
