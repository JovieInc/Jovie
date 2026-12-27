import registry from '../stream-registry.json';
import type { Activation } from './rules';
import type { Purpose } from './templates';

interface Gate {
  status: string;
  stream: string;
  enabledAt?: string;
  cardId?: string;
}
export const gates: Record<Purpose, Gate> = registry.purposes;
export function activation(now = Date.now()) {
  const active: Activation = {};
  for (const id of Object.keys(gates) as Purpose[]) {
    const gate = gates[id];
    const since = Date.parse(gate.enabledAt ?? '');
    if (
      gate.status === 'open' &&
      since <= now &&
      gate.stream === (id === 'founder' ? 'founder' : 'lifecycle') &&
      (id === 'founder' || gate.cardId)
    )
      active[id] = since;
  }
  return active;
}
