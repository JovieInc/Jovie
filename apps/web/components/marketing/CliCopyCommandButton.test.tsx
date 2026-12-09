import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CliCopyCommandButton } from './CliCopyCommandButton';

describe('CliCopyCommandButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('copies the command to the clipboard', async () => {
    render(<CliCopyCommandButton command='npx -y @jovie/cli link demo' />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'npx -y @jovie/cli link demo'
    );
    expect(screen.getByRole('button', { name: 'Copied' })).toBeVisible();
  });
});
