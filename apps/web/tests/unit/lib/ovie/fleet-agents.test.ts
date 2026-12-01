import {
  type AgentRoomEvent,
  projectAgentRoom,
} from '@jovie/agent-transport-contracts/agent-room';
import { describe, expect, it } from 'vitest';
import { fleetAgentRowsFromRoster } from '@/lib/ovie/fleet-agents';
import { OVIE_FLEET_ROSTER } from '@/lib/ovie/fleet-room';

const now = new Date('2026-12-01T00:00:00Z');
const message: AgentRoomEvent = {
  schema: 'jovie.agent-room-event/v1',
  id: 'linear-comment:agents-readiness-test',
  roomId: OVIE_FLEET_ROSTER.roomId,
  source: 'linear',
  at: '2026-11-30T23:59:00Z',
  agentId: 'summer',
  speakerLabel: 'Summer',
  to: 'fleet',
  kind: 'message',
  excerpt: 'Repair is in progress.',
  thread: { ref: 'JOV-16294', title: null, url: null },
};

function room(events: readonly AgentRoomEvent[] = []) {
  return {
    status: 'ok' as const,
    view: projectAgentRoom(OVIE_FLEET_ROSTER, events, now),
  };
}

describe('fleetAgentRowsFromRoster', () => {
  it('keeps every roster member unverified when no readiness evidence exists', () => {
    const rows = fleetAgentRowsFromRoster();
    expect(rows).toHaveLength(OVIE_FLEET_ROSTER.agents.length);
    for (const row of rows) {
      expect(row.readiness).toBe('unverified');
      expect(row.presence).toBeNull();
      expect(row.lastAt).toBeNull();
      expect(row).not.toHaveProperty('readinessGaps');
    }
    expect(rows.find(row => row.id === 'tim')?.readiness).toBe('unverified');
  });

  it.each([
    ['current activity', message, 'active'],
    ['stale activity', { ...message, at: '2026-11-28T23:59:00Z' }, 'quiet'],
    ['failure activity', { ...message, kind: 'error' as const }, 'blocked'],
  ] as const)(
    'preserves %s separately from readiness',
    (_, event, presence) => {
      const rows = fleetAgentRowsFromRoster(OVIE_FLEET_ROSTER, room([event]));
      expect(rows.find(row => row.id === 'summer')).toMatchObject({
        readiness: 'unverified',
        presence,
        lastAt: event.at,
      });
      expect(rows.find(row => row.id === 'tim')).toMatchObject({
        readiness: 'unverified',
        presence: 'unseen',
        lastAt: null,
      });
    }
  );

  it('distinguishes an observed empty room from a source that could not be read', () => {
    const empty = room();
    const observed = fleetAgentRowsFromRoster(OVIE_FLEET_ROSTER, empty);
    expect(observed.every(row => row.presence === 'unseen')).toBe(true);

    const unavailable = fleetAgentRowsFromRoster(OVIE_FLEET_ROSTER, {
      ...empty,
      status: 'unavailable',
    });
    for (const row of unavailable) {
      expect(row.presence).toBeNull();
      expect(row.lastAt).toBeNull();
      expect(row.readiness).toBe('unverified');
    }
  });

  it('does not present a cached active row as observed when its source fails', () => {
    const rows = fleetAgentRowsFromRoster(OVIE_FLEET_ROSTER, {
      ...room([message]),
      status: 'unavailable',
    });
    expect(rows.find(row => row.id === 'summer')).toMatchObject({
      readiness: 'unverified',
      presence: null,
      lastAt: null,
    });
  });
});
