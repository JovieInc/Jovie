import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { EntityRail } from './EntityRail';
import { EntityRail as Renderer } from './EntityRailView';
import { ENTITY_RAIL_ENTITY_TABLE } from './entityRailConfig';

it('shares the release definition across Work and Releases', () => {
  expect(EntityRail).toBe(Renderer);
  expect(ENTITY_RAIL_ENTITY_TABLE.work).toBe(ENTITY_RAIL_ENTITY_TABLE.release);
});

it('keeps the public rail entry accessible without measured values', async () => {
  const { container } = render(
    <EntityRail
      isOpen
      onClose={vi.fn()}
      entityType='release'
      data={{ identity: { title: 'Night Ferry', who: 'Ivo Lindqvist' } }}
    />
  );
  expect(container).toHaveTextContent('Night Ferry');
  await expectNoA11yViolations(container);
});
