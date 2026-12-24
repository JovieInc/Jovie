import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getEndUserPerfRouteById } from '../../scripts/performance-route-manifest';
import { SMOOTH_SURFACES } from '../../scripts/performance-smooth-manifest';

function requireRoute(id: string) {
  const route = getEndUserPerfRouteById(id);
  if (!route) throw new Error(`Missing perf route ${id}`);
  return route;
}

describe('audience readiness markers', () => {
  const AUDIENCE_READY_SELECTOR = '[data-testid="audience-overview"]';
  const audienceOverviewSource = readFileSync(
    path.resolve(
      __dirname,
      '../../components/features/dashboard/audience/AudienceOverview.tsx'
    ),
    'utf8'
  );

  it('waits for the marker the default Audience view renders', () => {
    expect(audienceOverviewSource).toContain("data-testid='audience-overview'");
  });

  it.each(['creator-contacts', 'creator-audience'])(
    '%s waits for the Audience overview',
    routeId => {
      expect(requireRoute(routeId).readySelectors.content).toEqual([
        AUDIENCE_READY_SELECTOR,
      ]);
    }
  );

  it('the smooth Audience surface waits for the Audience overview', () => {
    const surface = SMOOTH_SURFACES.find(entry => entry.id === 'audience');
    expect(surface?.interactionSelector).toBe(AUDIENCE_READY_SELECTOR);
  });
});
