import { describe, expect, it, vi } from 'vitest';
import {
  claimStaleScriptReload,
  hasUnsavedInput,
  isStaleScriptError,
  reloadOnceForStaleScript,
  STALE_SCRIPT_RELOAD_PREFIX,
} from './stale-script-recovery';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
    data,
  };
}

describe('stale script recovery', () => {
  it('treats a failed chunk load as a stale script and ignores an ordinary error', () => {
    expect(
      isStaleScriptError(
        new Error('Failed to load chunk /_next/static/chunks/app.js')
      )
    ).toBe(true);
    expect(isStaleScriptError(new Error('Loading chunk 4 failed'))).toBe(true);
    expect(
      isStaleScriptError(new Error('Cannot read properties of undefined'))
    ).toBe(false);
    expect(
      isStaleScriptError(
        new Error(
          'Failed to find Server Action "abc". This request might be from an older deployment.'
        )
      )
    ).toBe(false);
  });

  it('records the build before allowing one reload', () => {
    const storage = memoryStorage();
    expect(claimStaleScriptReload('build-a', storage)).toBe(true);
    expect(storage.data[STALE_SCRIPT_RELOAD_PREFIX + 'build-a']).toBe('1');
    expect(claimStaleScriptReload('build-a', storage)).toBe(false);
    expect(claimStaleScriptReload('build-b', storage)).toBe(true);
  });

  it('does not reload when the store cannot be written', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(claimStaleScriptReload('build-a', storage)).toBe(false);
  });

  it('detects unsaved field input', () => {
    document.body.innerHTML = '<input value="kept" />';
    const input = document.querySelector('input');
    if (input) input.value = 'changed';
    expect(hasUnsavedInput(document)).toBe(true);
    document.body.innerHTML = '<input value="kept" />';
    expect(hasUnsavedInput(document)).toBe(false);
  });

  it('reloads once for a chunk error and then stops', async () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    const error = new Error(
      'Failed to fetch dynamically imported module /old.js'
    );
    await expect(
      reloadOnceForStaleScript(error, {
        reload,
        storage,
        readBuildId: async () => 'build-a',
        root: document,
      })
    ).resolves.toBe(true);
    await expect(
      reloadOnceForStaleScript(error, {
        reload,
        storage,
        readBuildId: async () => 'build-a',
        root: document,
      })
    ).resolves.toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload an ordinary error or a page with unsaved input', async () => {
    const reload = vi.fn();
    document.body.innerHTML = '<textarea>draft</textarea>';
    const area = document.querySelector('textarea');
    if (area) area.value = 'draft changed';
    await expect(
      reloadOnceForStaleScript(new Error('render failed'), {
        reload,
        storage: memoryStorage(),
        readBuildId: async () => 'build-a',
        root: document,
      })
    ).resolves.toBe(false);
    await expect(
      reloadOnceForStaleScript(new Error('Loading chunk 9 failed'), {
        reload,
        storage: memoryStorage(),
        readBuildId: async () => 'build-a',
        root: document,
      })
    ).resolves.toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
