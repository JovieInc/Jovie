import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
}));

import {
  copyRichTextToClipboard,
  copyToClipboard,
  useClipboard,
} from '@/hooks/useClipboard';

describe('useClipboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset clipboard API mock
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('should start with idle status', () => {
    const { result } = renderHook(() => useClipboard());

    expect(result.current.status).toBe('idle');
    expect(result.current.isCopying).toBe(false);
    expect(result.current.isSuccess).toBe(false);
    expect(result.current.isError).toBe(false);
  });

  it('reports pending immediately and blocks a second copy in the same turn', async () => {
    let complete!: () => void;
    const write = vi.fn(
      () =>
        new Promise<void>(resolve => {
          complete = resolve;
        })
    );
    Object.assign(navigator, { clipboard: { writeText: write } });
    const { result } = renderHook(() => useClipboard());
    let operation!: Promise<boolean>;
    act(() => {
      operation = result.current.copy('first');
      void result.current.copy('duplicate');
    });
    expect(result.current.isCopying).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    await act(async () => {
      complete();
      await operation;
    });
    expect(result.current.isCopying).toBe(false);
    expect(result.current.status).toBe('success');
  });

  it('ignores stale completion after reset, a newer request, and unmount', async () => {
    const completions: Array<() => void> = [];
    const onSuccess = vi.fn();
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn(
          () => new Promise<void>(resolve => completions.push(resolve))
        ),
      },
    });
    const { result, unmount } = renderHook(() => useClipboard({ onSuccess }));
    let old!: Promise<boolean>;
    act(() => {
      old = result.current.copy('old');
    });
    act(() => result.current.reset());
    let current!: Promise<boolean>;
    act(() => {
      current = result.current.copy('new');
    });
    await act(async () => {
      completions[0]();
      await old;
    });
    expect(result.current.isCopying).toBe(true);
    expect(result.current.status).toBe('idle');
    expect(onSuccess).not.toHaveBeenCalled();
    unmount();
    await act(async () => {
      completions[1]();
      await current;
    });
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('retains initiating focus when copying with the legacy fallback', async () => {
    Object.assign(navigator, { clipboard: undefined });
    document.execCommand = vi.fn().mockReturnValue(true);
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    const { result } = renderHook(() => useClipboard());
    await act(async () => {
      await result.current.copy('text');
    });
    expect(button).toHaveFocus();
    button.remove();
  });

  it('should copy text successfully using Clipboard API', async () => {
    const { result } = renderHook(() => useClipboard());

    let success: boolean;
    await act(async () => {
      success = await result.current.copy('Hello, World!');
    });

    expect(success!).toBe(true);
    expect(result.current.status).toBe('success');
    expect(result.current.isSuccess).toBe(true);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Hello, World!');
  });

  it('should call onSuccess callback on successful copy', async () => {
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useClipboard({ onSuccess }));

    await act(async () => {
      await result.current.copy('text');
    });

    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('should handle Clipboard API failure with fallback', async () => {
    // Mock Clipboard API to fail
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockRejectedValue(new Error('Not allowed')),
      },
    });

    // Mock document.execCommand for fallback
    document.execCommand = vi.fn().mockReturnValue(true);

    const { result } = renderHook(() => useClipboard());

    let success: boolean;
    await act(async () => {
      success = await result.current.copy('fallback text');
    });

    expect(success!).toBe(true);
    expect(result.current.isSuccess).toBe(true);
  });

  it('should set error status when all copy methods fail', async () => {
    // No clipboard API
    Object.assign(navigator, {
      clipboard: undefined,
    });

    // Fallback also fails
    document.execCommand = vi.fn().mockReturnValue(false);

    const onError = vi.fn();
    const { result } = renderHook(() => useClipboard({ onError }));

    let success: boolean;
    await act(async () => {
      success = await result.current.copy('text');
    });

    expect(success!).toBe(false);
    expect(result.current.status).toBe('error');
    expect(result.current.isError).toBe(true);
    expect(onError).toHaveBeenCalled();
  });

  it('should reset status manually', async () => {
    const { result } = renderHook(() => useClipboard());

    await act(async () => {
      await result.current.copy('text');
    });
    expect(result.current.isSuccess).toBe(true);

    act(() => {
      result.current.reset();
    });
    expect(result.current.status).toBe('idle');
  });

  it('should auto-reset status after delay', async () => {
    vi.useFakeTimers();

    const { result } = renderHook(() => useClipboard({ resetDelay: 1000 }));

    await act(async () => {
      await result.current.copy('text');
    });
    expect(result.current.isSuccess).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.status).toBe('idle');

    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });
});

describe('copyToClipboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('should copy text using Clipboard API', async () => {
    const result = await copyToClipboard('test');
    expect(result).toBe(true);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('test');
  });

  it('should use fallback when Clipboard API is unavailable', async () => {
    Object.assign(navigator, { clipboard: undefined });
    document.execCommand = vi.fn().mockReturnValue(true);

    const result = await copyToClipboard('test');
    expect(result).toBe(true);
  });

  it('should return false when all methods fail', async () => {
    Object.assign(navigator, { clipboard: undefined });
    document.execCommand = vi.fn().mockReturnValue(false);

    const result = await copyToClipboard('test');
    expect(result).toBe(false);
  });
});

describe('copyRichTextToClipboard', () => {
  const signature = { html: '<b>Sasha Waves</b>', text: 'Sasha Waves' };

  class MockClipboardItem {
    constructor(readonly items: Record<string, Blob>) {}
  }

  beforeEach(() => {
    vi.stubGlobal('ClipboardItem', MockClipboardItem);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers the formatted version and the plain text together', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { write } });

    expect(await copyRichTextToClipboard(signature)).toBe(true);

    const { items } = write.mock.calls[0]?.[0]?.[0] as MockClipboardItem;
    expect(Object.keys(items)).toEqual(['text/html', 'text/plain']);
    expect(items['text/html']?.type).toBe('text/html');
    expect(items['text/html']?.size).toBe(signature.html.length);
    expect(items['text/plain']?.size).toBe(signature.text.length);
  });

  it.each([
    ['is missing', undefined],
    [
      'refuses',
      { write: vi.fn().mockRejectedValue(new Error('NotAllowedError')) },
    ],
  ])(
    'copies rendered content, never code, when the Clipboard API %s',
    async (_, clipboard) => {
      Object.assign(navigator, { clipboard });
      let copied = '';
      document.execCommand = vi.fn(() => {
        copied = document.getSelection()?.toString() ?? '';
        return true;
      });

      expect(await copyRichTextToClipboard(signature)).toBe(true);
      expect(copied).toBe('Sasha Waves');
      expect(document.body.textContent).not.toContain('Sasha Waves');
    }
  );

  it('reports failure when nothing could be copied', async () => {
    Object.assign(navigator, { clipboard: undefined });
    document.execCommand = vi.fn().mockReturnValue(false);

    expect(await copyRichTextToClipboard(signature)).toBe(false);
  });
});
