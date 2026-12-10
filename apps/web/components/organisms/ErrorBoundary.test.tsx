import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureErrorInSentry } from '@/lib/errors/capture';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import ErrorBoundary from './ErrorBoundary';

vi.mock('@/lib/errors/capture', () => ({
  captureErrorInSentry: vi.fn(),
}));

describe('ErrorBoundary', () => {
  beforeEach(() => {
    vi.mocked(captureErrorInSentry).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports the error, shows the recovery card and retries, axe-clean', async () => {
    const reset = vi.fn();
    const retry = vi.fn();
    const user = userEvent.setup();
    const error = Object.assign(new Error('Request timed out'), {
      digest: 'abc123',
    });
    const { container } = render(
      <ErrorBoundary
        error={error}
        reset={reset}
        retry={retry}
        context='Dashboard'
      />
    );

    expect(captureErrorInSentry).toHaveBeenCalledWith(error, 'dashboard', {
      digest: 'abc123',
      errorRef: undefined,
      deploymentSkew: false,
    });
    expect(
      screen.getByRole('heading', { name: 'Something went wrong' })
    ).toBeVisible();
    expect(
      screen.getByText("We couldn't load this page. Give it another try.")
    ).toBeVisible();
    await expectNoA11yViolations(container);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it('falls back to reset when the caller has no Next retry', async () => {
    const reset = vi.fn();
    const user = userEvent.setup();
    render(
      <ErrorBoundary error={new Error('x')} reset={reset} context='Dashboard' />
    );

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('tags the Sentry event with the same reference the card shows', () => {
    render(
      <ErrorBoundary
        error={new Error('Render failed')}
        reset={vi.fn()}
        context='Shell'
      />
    );

    const [, , extra] = vi.mocked(captureErrorInSentry).mock.calls[0];
    expect(extra?.errorRef).toMatch(/^ref-[a-z0-9]{4}-[a-f0-9]{4}$/);
    expect(screen.getByText(`Error ID: ${extra?.errorRef}`)).toBeVisible();
  });

  it('shows a caller message and an error without a digest, axe-clean', async () => {
    const { container } = render(
      <ErrorBoundary
        error={new Error('Releases failed')}
        reset={vi.fn()}
        context='Releases'
        message='Your releases could not load.'
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your releases could not load.'
    );
    expect(captureErrorInSentry).toHaveBeenCalledWith(
      expect.any(Error),
      'releases',
      {
        digest: undefined,
        errorRef: expect.stringMatching(/^ref-/),
        deploymentSkew: false,
      }
    );
    await expectNoA11yViolations(container);
  });

  it('asks for a reload after a deployment skew and tags it in Sentry, axe-clean', async () => {
    const reset = vi.fn();
    const { container } = render(
      <ErrorBoundary
        error={new Error('Failed to find server action. Refresh.')}
        reset={reset}
        context='Global'
      />
    );

    expect(screen.getByRole('heading', { name: 'App updated' })).toBeVisible();
    expect(
      screen.getByText('The app was just updated. Reload to continue.')
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Try again' })
    ).not.toBeInTheDocument();
    expect(captureErrorInSentry).toHaveBeenCalledWith(
      expect.any(Error),
      'global',
      { digest: undefined, errorRef: undefined, deploymentSkew: true }
    );
    await expectNoA11yViolations(container);
  });

  it.each([
    ['Turbopack', 'Failed to load chunk /_next/static/chunks/0a1b2c.js'],
    ['webpack', 'Loading chunk 482 failed.'],
    [
      'Chromium dynamic import',
      'Failed to fetch dynamically imported module: https://jov.ie/_next/static/chunks/x.js',
    ],
    ['WebKit dynamic import', 'Importing a module script failed.'],
  ])('treats a stale %s chunk as an app update, not a dead end', (_, text) => {
    render(
      <ErrorBoundary error={new Error(text)} reset={vi.fn()} context='Shell' />
    );

    expect(screen.getByRole('heading', { name: 'App updated' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
    expect(screen.queryByText(/Error ID/)).not.toBeInTheDocument();
  });

  it('keeps long and right-to-left messages axe-clean', async () => {
    const message = 'تعذر تحميل هذه الصفحة. '.repeat(10).trim();
    const { container } = render(
      <div dir='rtl'>
        <ErrorBoundary
          error={new Error('x')}
          reset={vi.fn()}
          context='Dashboard'
          message={message}
        />
      </div>
    );

    expect(screen.getByText(message)).toBeVisible();
    await expectNoA11yViolations(container);
  });
});
