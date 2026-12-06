import type { TimActionsResponse } from '@/lib/hud/linear-actions';
import { type OvieInbox, projectOvieInbox } from './inbox';

export async function readOperatorAsks(
  signal: AbortSignal
): Promise<OvieInbox> {
  try {
    const response = await fetch('/api/admin/hud/tim-actions', {
      signal,
      cache: 'no-store',
    });
    if (response.ok) {
      const linear: TimActionsResponse = await response.json();
      if (linear.observation === 'ok' || linear.observation === 'empty') {
        return projectOvieInbox([], [], null, [], linear);
      }
    }
  } catch {
    signal.throwIfAborted();
  }
  return {
    cases: [],
    issues: [
      'Linear requests could not be loaded. Retry to check this source.',
    ],
  };
}
