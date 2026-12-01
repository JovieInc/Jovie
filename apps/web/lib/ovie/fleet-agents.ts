import type {
  AgentRoomAgentView,
  AgentRoomRosterEntry,
  AgentRoomView,
} from '@jovie/agent-transport-contracts/agent-room';
import { OVIE_FLEET_ROSTER } from '@/lib/ovie/fleet-room';

/** A room observation proves activity, never onboarding or execution readiness. */
export interface FleetAgentPresenceSnapshot {
  readonly status: 'ok' | 'unavailable';
  readonly view: Pick<AgentRoomView, 'agents' | 'generatedAt'>;
}

export interface FleetAgentTableRow {
  readonly id: string;
  readonly fleetId: string;
  readonly role: string;
  readonly kind: AgentRoomRosterEntry['kind'];
  readonly defaultDisplayName: string;
  readonly readiness: 'unverified';
  /** Null means no usable observation; unseen is an observed member with no events. */
  readonly presence: AgentRoomAgentView['presence'] | null;
  readonly lastAt: string | null;
}

/** Keep roster identity, observed room activity, and unverified readiness separate. */
export function fleetAgentRowsFromRoster(
  roster = OVIE_FLEET_ROSTER,
  snapshot?: FleetAgentPresenceSnapshot
): FleetAgentTableRow[] {
  const observed = new Map(
    snapshot?.status === 'ok'
      ? snapshot.view.agents.map(agent => [agent.id, agent] as const)
      : []
  );
  return roster.agents.map(entry => {
    const activity = observed.get(entry.id);
    return {
      id: entry.id,
      fleetId: entry.id,
      role: entry.role,
      kind: entry.kind,
      defaultDisplayName: entry.name,
      readiness: 'unverified',
      presence: activity?.presence ?? null,
      lastAt: activity?.lastAt ?? null,
    };
  });
}
