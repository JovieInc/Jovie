import { fn } from 'storybook/test';
import { EntityRail } from './EntityRail';
import { ENTITY_RAIL_ENTITY_TABLE } from './entityRailConfig';

const meta = { title: 'Molecules/Drawer/EntityRail', component: EntityRail };
export default meta;
export const Details = {
  args: {
    isOpen: true,
    onClose: fn(),
    entityType: 'release',
    data: ENTITY_RAIL_ENTITY_TABLE.release({
      identity: { title: 'Night Ferry', who: 'Ivo Lindqvist' },
      providers: [],
      details: [{ kind: 'properties', items: [{ label: 'Tracks', value: 1 }] }],
    }),
  },
};
