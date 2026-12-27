import registry from '../stream-registry.json';
import { isNote, notes } from './purposes';
import type { Activation } from './rules';
import type { Purpose } from './templates';

export const start = Date.parse('2026-12-27T03:00:00Z');
export const standing = ['confirm', 'share', 'fan', 'week'] as const;
export const lifecyclePurposes = [...notes, 'checkout', ...standing] as const;
interface Gate {
  enabledAt?: string;
  cardId?: string;
}
export const gates: Partial<Record<Purpose, Gate>> = registry.lifecycleSettings;
/** `released` moves the standing emails' start to the release itself. */
export function activation(now = Date.now(), released = start) {
  const active: Activation = {};
  for (const id of lifecyclePurposes) {
    const automatic = standing.some(p => p === id);
    const since = automatic
      ? Math.max(start, released)
      : Date.parse(gates[id]?.enabledAt ?? '');
    if (
      registry.purposes[id] === 'active' &&
      since <= now &&
      (automatic || isNote(id) || gates[id]?.cardId)
    )
      active[id] = since;
  }
  return active;
}
export const founderMode =
  registry.founderMode === 'automatic' ? 'automatic' : 'by-hand';
export function notesOn(now: number) {
  const enabled = activation(now);
  return notes.some(id => enabled[id] !== undefined);
}
