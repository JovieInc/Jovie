import registry from '../stream-registry.json';
import { isNote, notes } from './purposes';
import type { Activation } from './rules';
import type { Purpose } from './templates';

interface Gate {
  status: string;
  stream: string;
  enabledAt?: string;
  cardId?: string;
}
export const gates: Record<Purpose, Gate> = registry.purposes;
export const lifecyclePurposes = [
  ...notes,
  'checkout',
  'confirm',
  'share',
  'fan',
  'week',
] as const;
export function activation(now = Date.now()) {
  const active: Activation = {};
  for (const id of lifecyclePurposes) {
    const gate = gates[id];
    const since = Date.parse(gate.enabledAt ?? '');
    if (
      gate.status === 'open' &&
      since <= now &&
      gate.stream === (isNote(id) ? 'founder' : 'lifecycle') &&
      (isNote(id) || gate.cardId)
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
