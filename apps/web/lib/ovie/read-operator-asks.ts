import type { DesignProposal } from '@/lib/agent-os/design-lab/types';
import type { TimActionsResponse } from '@/lib/hud/linear-actions';
import { type OvieInbox, projectOvieInbox } from './inbox';

async function readLinearAsks(signal: AbortSignal): Promise<OvieInbox> {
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

async function readDesignAsks(signal: AbortSignal): Promise<OvieInbox> {
  try {
    const response = await fetch('/api/admin/design-lab/proposals', {
      signal,
      cache: 'no-store',
    });
    if (response.ok) {
      const { proposals }: { readonly proposals: readonly DesignProposal[] } =
        await response.json();
      return projectOvieInbox(proposals, [], null);
    }
  } catch {
    signal.throwIfAborted();
  }
  return {
    cases: [],
    issues: [
      'Design decisions could not be loaded. Retry to check this source.',
    ],
  };
}

export async function readOperatorAsks(
  signal: AbortSignal
): Promise<OvieInbox> {
  const [linear, design] = await Promise.all([
    readLinearAsks(signal),
    readDesignAsks(signal),
  ]);
  return {
    cases: [...linear.cases, ...design.cases],
    issues: [...linear.issues, ...design.issues],
  };
}
