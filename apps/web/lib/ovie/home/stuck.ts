/**
 * One answer to "what's stuck" (JOV-17731, JOV-17774 derived-status home).
 * Home's bottleneck card is the only surface that answers it; this folds the
 * two sources that used to render elsewhere into that card: the pipeline
 * bottleneck snapshot (was a banner over Jovie's opportunity inbox) and the
 * fleet verdict (was a panel on Fleet). It also marks the row working the
 * bottleneck as stalled from its last activity, never from its label.
 */

import { APP_ROUTES } from '@/constants/routes';
import type { HomeLoopRow } from '@/lib/home-loop/contract';
import {
  isPipelineBottleneckFresh,
  type MergedPipelineBottleneck,
} from '@/lib/ovie/pipeline-bottleneck';
import type { CompanyBlocker } from './company-blocker';
import type { FleetVerdict } from './fleet-verdict';
import type { OvieShipStage } from './shipping-home';
import type { StoryFirstBottleneck } from './story-first';

/** No progress for this long while still open means stalled, whatever its status says. */
export const STALLED_AFTER_MS = 48 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Drill-downs for detail; none of them answers "what's stuck" on its own. */
export const STUCK_DRILL_DOWNS = [
  { label: 'Shipping', href: APP_ROUTES.ADMIN_SHIPPING },
  { label: 'Fleet', href: APP_ROUTES.ADMIN_OPERATIONS },
  { label: 'Ops', href: APP_ROUTES.ADMIN_OPS },
] as const;

/** "3d" or "50h" without progress, or null while the row is still moving. */
export function stalledFor(
  updatedAt: string | null,
  now: number
): string | null {
  if (!updatedAt) return null;
  const at = Date.parse(updatedAt);
  if (!Number.isFinite(at)) return null;
  const idle = now - at;
  if (idle < STALLED_AFTER_MS) return null;
  return idle >= 3 * DAY_MS
    ? `${Math.floor(idle / DAY_MS)}d`
    : `${Math.floor(idle / HOUR_MS)}h`;
}

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
});

function pipelineStory(
  pipeline: MergedPipelineBottleneck
): StoryFirstBottleneck {
  const metric = pipeline.metric ? ` · ${pipeline.metric}` : '';
  if (pipeline.status === 'needs-you') {
    const cost = pipeline.cost
      ? `${dollars.format(pipeline.cost.monthlyUsd).replace(/\.00$/, '')} recurring · ${pipeline.cost.item}`
      : null;
    return {
      tone: 'bad',
      eyebrow: 'Needs you · Pipeline',
      title: pipeline.rank1?.oneLine ?? 'Pipeline evidence is held for you',
      body: `${pipeline.impact ?? 'Impact not measured'}${metric}`,
      moving: null,
      needs: cost ?? 'Cost not measured',
      since: null,
      detailsHref: pipeline.statusLink ?? null,
    };
  }
  return {
    tone: 'warn',
    eyebrow: 'Bottleneck · Pipeline',
    title: pipeline.rank1?.oneLine ?? 'Pipeline bottleneck',
    body: `Agents are on it${metric}.`,
    moving: pipeline.owner
      ? { label: pipeline.owner, href: pipeline.statusLink ?? null }
      : null,
    needs: null,
    since: null,
    detailsHref: pipeline.statusLink ?? null,
  };
}

function fleetStory(fleet: FleetVerdict): StoryFirstBottleneck {
  return {
    tone: fleet.level === 'down' ? 'bad' : 'warn',
    eyebrow: 'Bottleneck · Fleet',
    title: fleet.headline,
    body:
      fleet.reasons.length > 1
        ? fleet.reasons.slice(1).join('; ')
        : 'Agents are not making progress until this clears.',
    moving: null,
    needs: null,
    since: null,
    detailsHref: APP_ROUTES.ADMIN_OPERATIONS,
  };
}

function markStalled(
  story: StoryFirstBottleneck,
  rows: readonly HomeLoopRow<OvieShipStage>[],
  now: number
): StoryFirstBottleneck {
  if (!story.moving?.href) return story;
  const row = rows.find(
    item => !item.complete && item.url === story.moving?.href
  );
  const stalled = row ? stalledFor(row.updatedAt, now) : null;
  return stalled
    ? { ...story, moving: { ...story.moving, stalledFor: stalled } }
    : story;
}

/**
 * Order: a revenue blocker wins (unchanged), then a pipeline escalation that
 * needs Tim, then a fleet that is down, then the shipping floor, then an
 * agentic pipeline bottleneck or a degraded fleet over a clear card. Stale
 * pipeline snapshots are ignored rather than shown as current.
 */
export function foldStuckSources(
  base: StoryFirstBottleneck,
  input: {
    readonly revenue: CompanyBlocker | null;
    readonly pipeline: MergedPipelineBottleneck | null;
    readonly fleet: FleetVerdict | null;
    readonly rows: readonly HomeLoopRow<OvieShipStage>[];
    readonly now: number;
  }
): StoryFirstBottleneck {
  if (base.tone === 'loading') return base;
  const pipeline =
    input.pipeline &&
    input.pipeline.status !== 'clear' &&
    isPipelineBottleneckFresh(input.pipeline.observedAt, input.now)
      ? input.pipeline
      : null;
  const fleet =
    input.fleet &&
    input.fleet.level !== 'healthy' &&
    input.fleet.level !== 'unknown'
      ? input.fleet
      : null;

  let story = base;
  let fleetShown = false;
  if (!input.revenue) {
    if (pipeline?.status === 'needs-you') story = pipelineStory(pipeline);
    else if (fleet?.level === 'down') {
      story = fleetStory(fleet);
      fleetShown = true;
    } else if (base.tone === 'clear' && pipeline)
      story = pipelineStory(pipeline);
    else if (base.tone === 'clear' && fleet) {
      story = fleetStory(fleet);
      fleetShown = true;
    }
  }

  return {
    ...markStalled(story, input.rows, input.now),
    fleet: fleet && !fleetShown ? fleet.headline : null,
    drillDowns: STUCK_DRILL_DOWNS,
  };
}
