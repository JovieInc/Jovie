'use client';

import { Input } from '@jovie/ui';
import { HudStatusPill } from '@/app/app/(shell)/admin/ops/HudStatusPill';
import { AGENT_PRESENCE_LABEL } from '@/components/features/agent-room/AgentRoster';
import { DrawerSection } from '@/components/molecules/drawer/DrawerSection';
import {
  EntityHeader,
  EntityHeaderThumbnail,
} from '@/components/molecules/drawer/EntityHeader';
import { AdminDetailRail } from '@/features/admin/layout/AdminDetailRail';
import type { FleetAgentTableRow } from '@/lib/ovie/fleet-agents';
import { formatTimestampUTC } from '@/lib/utils/date-formatting';

export interface FleetAgentRailProps {
  readonly row: FleetAgentTableRow | null;
  readonly displayName: string;
  readonly onDisplayNameChange: (name: string) => void;
  readonly onClose: () => void;
}

export function FleetAgentRail({
  row,
  displayName,
  onDisplayNameChange,
  onClose,
}: FleetAgentRailProps) {
  if (!row) {
    return (
      <AdminDetailRail
        isOpen={false}
        ariaLabel='Fleet agent profile'
        scrollStrategy='child'
        title='Agent profile'
        onClose={onClose}
        headerMode='minimal'
        isEmpty
        emptyMessage='Select an agent to view profile, room activity, and readiness.'
      >
        {null}
      </AdminDetailRail>
    );
  }

  const presence = row.presence;

  return (
    <AdminDetailRail
      isOpen
      data-testid='fleet-agent-rail'
      ariaLabel={`${displayName} profile`}
      scrollStrategy='child'
      title={displayName}
      onClose={onClose}
      headerMode='minimal'
    >
      <EntityHeader
        title={displayName}
        subtitle={row.role}
        thumbnail={
          <EntityHeaderThumbnail variant='person' name={displayName} />
        }
        statusGlyph={<HudStatusPill label='Unverified' tone='neutral' />}
      />
      <div className='px-3 text-2xs text-tertiary-token'>
        <p>
          Room activity:{' '}
          <span className='text-secondary-token'>
            {presence ? AGENT_PRESENCE_LABEL[presence] : 'Unknown'}
          </span>
        </p>
        {row.lastAt ? (
          <p>
            Last message:{' '}
            <time dateTime={row.lastAt}>{formatTimestampUTC(row.lastAt)}</time>
          </p>
        ) : null}
      </div>

      <DrawerSection title='Display name'>
        <Input
          value={displayName}
          onChange={event => onDisplayNameChange(event.target.value)}
          aria-label='Display Name'
          data-testid='fleet-agent-display-name'
        />
        <p className='mt-1.5 text-2xs text-tertiary-token'>
          Session only. Edits last until you leave or reload this page.
        </p>
      </DrawerSection>

      <DrawerSection title='Fleet id'>
        <p className='font-mono text-xs text-secondary-token'>{row.fleetId}</p>
      </DrawerSection>

      <DrawerSection title='Readiness'>
        <p
          className='text-xs text-secondary-token'
          data-testid='fleet-agent-readiness'
          data-fleet-readiness={row.readiness}
        >
          Readiness is unverified. Room activity does not confirm that an agent
          is ready to run.
        </p>
      </DrawerSection>
    </AdminDetailRail>
  );
}
