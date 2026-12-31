/**
 * One automatic reload for a failed script or chunk load.
 * The attempt is recorded for the current build before the reload.
 * A blocked store, unsaved input, or a second failure does not reload.
 */

import { CHUNK_LOAD_ERROR_PATTERNS } from '@/lib/errors/deployment-skew';
import { fetchBuildInfo } from '@/lib/hooks/useVersionMonitor';

export const STALE_SCRIPT_RELOAD_PREFIX = 'jovie:stale-script-reload:';

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name} ${error.message}`;
  if (typeof error === 'string') return error;
  return '';
}

/** True only for a missing script or chunk. Server-action skew is excluded. */
export function isStaleScriptError(error: unknown): boolean {
  const text = errorText(error).toLowerCase();
  if (!text) return false;
  if (text.includes('chunkloaderror')) return true;
  return CHUNK_LOAD_ERROR_PATTERNS.some(pattern => text.includes(pattern));
}

export function hasUnsavedInput(root: ParentNode = document): boolean {
  if (root.querySelector('[data-unsaved="true"]')) return true;
  const fields = root.querySelectorAll('input, textarea, select');
  for (const field of fields) {
    if (
      !(field instanceof HTMLInputElement) &&
      !(field instanceof HTMLTextAreaElement) &&
      !(field instanceof HTMLSelectElement)
    ) {
      continue;
    }
    if (field instanceof HTMLInputElement) {
      const type = field.type;
      if (
        type === 'hidden' ||
        type === 'button' ||
        type === 'submit' ||
        type === 'reset' ||
        type === 'checkbox' ||
        type === 'radio'
      ) {
        if (
          (type === 'checkbox' || type === 'radio') &&
          field.checked !== field.defaultChecked
        ) {
          return true;
        }
        continue;
      }
      if (field.value !== field.defaultValue) return true;
      continue;
    }
    if (field instanceof HTMLTextAreaElement) {
      if (field.value !== field.defaultValue) return true;
      continue;
    }
    const selected = [...field.options].some(
      option => option.selected !== option.defaultSelected
    );
    if (selected) return true;
  }
  const editables = root.querySelectorAll('[contenteditable="true"]');
  for (const node of editables) {
    const text = (node.textContent ?? '').trim();
    const initial = (node.getAttribute('data-initial') ?? '').trim();
    if (text !== '' && text !== initial) return true;
  }
  return false;
}

export function claimStaleScriptReload(
  buildId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage
): boolean {
  if (!buildId || buildId === 'unknown') return false;
  const key = STALE_SCRIPT_RELOAD_PREFIX + buildId;
  try {
    if (storage.getItem(key)) return false;
    storage.setItem(key, '1');
    return storage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export async function reloadOnceForStaleScript(
  error: unknown,
  options: {
    readonly reload?: () => void;
    readonly readBuildId?: () => Promise<string | null>;
    readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
    readonly root?: ParentNode;
  } = {}
): Promise<boolean> {
  if (!isStaleScriptError(error)) return false;
  const root = options.root ?? document;
  if (hasUnsavedInput(root)) return false;
  const readBuildId =
    options.readBuildId ??
    (async () => {
      const info = await fetchBuildInfo({ signal: undefined });
      return info?.buildId ?? null;
    });
  const buildId = await readBuildId();
  if (!buildId) return false;
  const storage = options.storage ?? sessionStorage;
  if (!claimStaleScriptReload(buildId, storage)) return false;
  (options.reload ?? (() => globalThis.location.reload()))();
  return true;
}
