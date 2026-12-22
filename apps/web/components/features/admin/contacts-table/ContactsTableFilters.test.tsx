import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { AdminContactStageMetrics } from './AdminContactsTable';
import { ContactsTableFilters } from './ContactsTableFilters';

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const metrics: AdminContactStageMetrics = {
  total: 5,
  suggested: 3,
  approved: 0,
  outreach: 0,
  profile_created: 0,
  certified: 0,
  signed_up: 1,
  claimed: 0,
  activated: 0,
  paying: 1,
  churned: 0,
};

const buildHref = (params: Record<string, string | null>) =>
  JSON.stringify(params);

function renderFilters(tag: string | null = null) {
  return render(
    <ContactsTableFilters
      stage='paying'
      tag={tag}
      tagOptions={[
        { tag: 'fundraising', count: 3 },
        { tag: 'bookface', count: 2 },
      ]}
      metrics={metrics}
      buildHref={buildHref}
    />
  );
}

describe('ContactsTableFilters', () => {
  const methods = [
    'hasPointerCapture',
    'releasePointerCapture',
    'setPointerCapture',
    'scrollIntoView',
  ] as const;
  const originals = methods.map(name =>
    Object.getOwnPropertyDescriptor(Element.prototype, name)
  );
  beforeAll(() => {
    for (const name of methods)
      if (!Element.prototype[name])
        Object.defineProperty(Element.prototype, name, {
          configurable: true,
          value: vi.fn(() => false),
        });
  });
  afterAll(() => {
    methods.forEach((name, index) => {
      const descriptor = originals[index];
      if (descriptor)
        Object.defineProperty(Element.prototype, name, descriptor);
      else Reflect.deleteProperty(Element.prototype, name);
    });
  });
  beforeEach(() => mockPush.mockClear());

  it('lists every tag with its people count', async () => {
    const user = userEvent.setup();
    renderFilters();
    await user.click(screen.getByRole('combobox', { name: 'Filter By Tag' }));
    expect(screen.getByRole('option', { name: 'All customers' })).toBeVisible();
    expect(screen.getByRole('option', { name: 'bookface (2)' })).toBeVisible();
  });

  it('selecting a tag resets stage and page', async () => {
    const user = userEvent.setup();
    renderFilters();
    await user.click(screen.getByRole('combobox', { name: 'Filter By Tag' }));
    await user.click(screen.getByRole('option', { name: 'fundraising (3)' }));
    expect(mockPush).toHaveBeenCalledWith(
      JSON.stringify({ tag: 'fundraising', stage: null, page: null })
    );
  });

  it('returns to all customers when the tag is cleared', async () => {
    const user = userEvent.setup();
    renderFilters('fundraising');
    await user.click(screen.getByRole('combobox', { name: 'Filter By Tag' }));
    await user.click(screen.getByRole('option', { name: 'All customers' }));
    expect(mockPush).toHaveBeenCalledWith(
      JSON.stringify({ tag: null, stage: null, page: null })
    );
  });

  it('filters by stage with stage counts', async () => {
    const user = userEvent.setup();
    renderFilters();
    await user.click(
      screen.getByRole('combobox', { name: 'Filter By Lifecycle Stage' })
    );
    await user.click(screen.getByRole('option', { name: 'Suggested (3)' }));
    expect(mockPush).toHaveBeenCalledWith(
      JSON.stringify({ stage: 'suggested', page: null })
    );
  });
});
