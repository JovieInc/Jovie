import { expect, it } from 'vitest';
import { EntityRail } from './EntityRail';
import { EntityRail as Renderer } from './EntityRailView';
import { ENTITY_RAIL_ENTITY_TABLE } from './entityRailConfig';

it('shares the release definition across Work and Releases', () => {
  expect(EntityRail).toBe(Renderer);
  expect(ENTITY_RAIL_ENTITY_TABLE.work).toBe(ENTITY_RAIL_ENTITY_TABLE.release);
});
