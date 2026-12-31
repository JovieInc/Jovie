import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaleScriptErrorFallback } from './StaleScriptErrorFallback';

const reloadOnce = vi.fn();

vi.mock('@/lib/errors/stale-script-recovery', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/errors/stale-script-recovery')
  >('@/lib/errors/stale-script-recovery');
  return {
    ...actual,
    reloadOnceForStaleScript: (...args: unknown[]) => reloadOnce(...args),
  };
});

describe('StaleScriptErrorFallback', () => {
  beforeEach(() => {
    reloadOnce.mockReset();
    reloadOnce.mockResolvedValue(false);
  });

  it('keeps Try again for an ordinary error and does not auto-reload', async () => {
    const user = userEvent.setup();
    const reset = vi.fn();
    render(
      <StaleScriptErrorFallback
        error={Object.assign(new Error('render failed'), { digest: 'd1' })}
        reset={reset}
        description='An unexpected error occurred.'
      />
    );

    expect(
      screen.getByText('An unexpected error occurred.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reloadOnce).not.toHaveBeenCalled();
  });

  it('offers one manual reload after a stale chunk error', async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    Object.defineProperty(globalThis, 'location', {
      value: { ...globalThis.location, reload },
      configurable: true,
    });
    const error = Object.assign(new Error('Loading chunk 4 failed'), {
      digest: 'd2',
    });

    render(
      <StaleScriptErrorFallback
        error={error}
        reset={vi.fn()}
        description='An unexpected error occurred.'
      />
    );

    expect(
      screen.getByText('The app was updated. Reload to continue.')
    ).toBeInTheDocument();
    expect(reloadOnce).toHaveBeenCalledWith(error);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
