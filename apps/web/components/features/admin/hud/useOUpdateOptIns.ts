import { APP_ROUTES } from '@/constants/routes';
import type { OvieCompanyTile } from '@/lib/ovie/home/company-tiles';
import { countLabel, type OUpdateSpec } from '@/lib/ovie/o-updates';

/**
 * What counts as a change for the O's update reveal, per query. Pure: each
 * function compares two reads and counts items that actually differ.
 */

export { linearUpdate, shippedUpdate } from '@/lib/queries/shipping-state';

/** Home glance tiles whose measured value changed. */
export const homeGlanceUpdate: OUpdateSpec<readonly OvieCompanyTile[]> = {
  key: 'ovie.home-glance',
  label: countLabel('number changed', 'numbers changed'),
  href: APP_ROUTES.ADMIN,
  countChanged: (previous, next) => {
    const before = new Map(previous.map(tile => [tile.key, tile.value]));
    return next.filter(
      tile =>
        tile.measured &&
        before.has(tile.key) &&
        before.get(tile.key) !== tile.value
    ).length;
  },
};
