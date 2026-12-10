import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureErrorInSentry } from '@/lib/errors/capture';
import ChatError from './error';

vi.mock('@/lib/errors/capture', () => ({
  captureErrorInSentry: vi.fn(),
}));

vi.mock('@/components/jovie/ChatWorkspaceSurface', () => ({
  ChatWorkspaceSurface: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

describe('ChatError', () => {
  beforeEach(() => {
    vi.mocked(captureErrorInSentry).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('reports the failure and retries through Next retry', async () => {
    const reset = vi.fn();
    const retry = vi.fn();
    const error = new Error('Conversation fetch failed');
    render(<ChatError error={error} reset={reset} retry={retry} />);

    expect(captureErrorInSentry).toHaveBeenCalledWith(error, 'chat', {
      digest: undefined,
      deploymentSkew: false,
    });
    expect(screen.getByText("Conversation couldn't load")).toBeVisible();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it('asks for a reload when a stale chunk failed to load', () => {
    render(
      <ChatError
        error={new Error('Failed to load chunk /_next/static/chunks/a.js')}
        reset={vi.fn()}
      />
    );

    expect(screen.getByText('App updated')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
    expect(captureErrorInSentry).toHaveBeenCalledWith(
      expect.any(Error),
      'chat',
      { digest: undefined, deploymentSkew: true }
    );
  });
});
