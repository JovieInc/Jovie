import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { EntityRail, type EntityRailProps } from './EntityRailView';
import {
  defineEntityRail,
  type EntityRailEntityConfig,
  RAIL_WIDTH,
} from './entityRailDefinition';

const identity = {
  title: 'Night Ferry',
  who: 'Ivo Lindqvist',
  facts: 'Electronic',
};
const key = { label: 'Clicks', value: 0 };
const tab = { id: 'details', label: 'Details', sections: [] };
if (false) {
  // @ts-expect-error identity is mandatory
  defineEntityRail<string>()(() => ({}));
  defineEntityRail<string>()(() => ({
    identity,
    // @ts-expect-error a fourth key value cannot fit
    keyValues: [key, key, key, key],
  }));
  defineEntityRail<string>()(() => ({
    identity,
    // @ts-expect-error five tabs are not a rail
    tabs: [tab, tab, tab, tab, tab],
  }));
  // @ts-expect-error layout belongs to the template
  defineEntityRail<string>()(() => ({ identity, className: 'p-0' }));
}

describe.each(['release', 'fan'] as const)('%s rail', entityType => {
  function view(options: Partial<EntityRailProps> = {}) {
    return (
      <EntityRail
        entityType={entityType}
        isOpen
        onClose={vi.fn()}
        data={{ identity }}
        {...options}
      />
    );
  }
  it('handles no selection, loading, plan, sharing and recovery', () => {
    const retry = vi.fn();
    const { rerender } = render(view({ data: null }));
    expect(screen.getByText(/Select a row/)).toBeVisible();
    rerender(view({ state: 'loading' }));
    expect(screen.getByRole('status', { name: 'Loading' })).toBeVisible();
    rerender(view({ state: 'locked' }));
    expect(screen.getByText('Locked on your plan')).toBeVisible();
    rerender(view({ state: 'unshared' }));
    expect(screen.getByText('Not shared by this fan')).toBeVisible();
    rerender(view({ state: { retry } }));
    fireEvent.click(screen.getByText('Try Again'));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('reserves measured zero, suppresses empty content and duplicated details, isolates errors', async () => {
    const retry = vi.fn();
    const { container } = render(
      view({
        data: {
          identity,
          keyValues: [
            key,
            { label: 'Unknown', value: null },
            { label: 'Visits', value: 12400 },
          ],
          tabs: [
            {
              ...tab,
              sections: [
                {
                  kind: 'properties',
                  items: [
                    { label: 'Clicks', value: 0 },
                    { label: 'Repeated', value: identity.facts },
                    { label: 'Type', value: 'Single' },
                  ],
                },
                { kind: 'text', label: 'Sources', retry },
              ],
            },
            {
              id: 'empty',
              label: 'Empty',
              sections: [{ kind: 'rows', items: [] }],
            },
          ],
        },
      })
    );
    expect(RAIL_WIDTH).toBe(360);
    expect(screen.getAllByText('Clicks')).toHaveLength(1);
    expect(screen.getByText('0')).toBeVisible();
    expect(screen.getByText('12.4K')).toBeVisible();
    expect(screen.queryByText(/Unknown|Duplicate|Repeated|Empty/)).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText('Single')).toBeVisible();
    expect(screen.getByText('Sources')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('They didn’t load');
    fireEvent.click(screen.getByText('Try Again'));
    expect(retry).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });
  it('keeps tab and table focus through a selection change and closes on Escape', () => {
    const onClose = vi.fn();
    const row = document.createElement('button');
    document.body.append(row);
    row.focus();
    const data: EntityRailEntityConfig = {
      identity,
      tabs: [
        { ...tab, sections: [{ kind: 'text', text: 'First' }] },
        {
          id: 'other',
          label: 'Other',
          sections: [{ kind: 'text', text: 'Second' }],
        },
      ],
    };
    const { rerender } = render(view({ data, onClose }));
    expect(row).toHaveFocus();
    fireEvent.click(screen.getByRole('tab', { name: 'Other' }));
    rerender(
      view({ data: { ...data, identity: { title: 'Mara Okafor' } }, onClose })
    );
    expect(screen.getByText('Second')).toBeVisible();
    screen.getByRole('button', { name: 'Close' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(row).toHaveFocus();
    row.remove();
  });
  it('retains rejected drafts, retries and handles conflicts explicitly', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(undefined);
    const data = (value: string): EntityRailEntityConfig => ({
      identity,
      tabs: [
        {
          ...tab,
          sections: [
            {
              kind: 'properties',
              items: [{ label: 'Note', value, editor: { kind: 'text', save } }],
            },
          ],
        },
      ],
    });
    const { rerender } = render(view({ data: data('Initial') }));
    fireEvent.click(screen.getByRole('button', { name: /Edit Note:/ }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Local draft' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('Saving…')).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Didn't save. It's still here."
    );
    expect(input).toHaveValue('Local draft');
    expect(screen.getByText('Save Again')).toBeVisible();
    rerender(view({ data: data('Remote') }));
    expect(screen.getByText('Changed on another device')).toBeVisible();
    fireEvent.click(screen.getByText('Keep Mine'));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith('Local draft');
  });
  it('keeps the live visibility and address on failure', async () => {
    const changeVisibility = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(undefined);
    const url = 'https://jov.ie/ivo/night-ferry';
    const user = userEvent.setup();
    render(
      view({
        data: {
          identity,
          primary: {
            kind: 'link',
            url,
            visibility: 'Private',
            changeVisibility,
          },
          tabs: [{ ...tab, sections: [{ kind: 'text', text: 'Notes' }] }],
        },
      })
    );
    await user.click(
      screen.getByRole('button', { name: 'Visibility Private' })
    );
    await user.click(screen.getByRole('menuitem', { name: 'Public' }));
    expect(await screen.findByText('Save Again')).toBeVisible();
    expect(screen.getByText('Private')).toBeVisible();
    expect(screen.getByRole('link')).toHaveAttribute('href', url);
    await user.click(screen.getByText('Save Again'));
    expect(changeVisibility).toHaveBeenCalledTimes(2);
  });
});

it('opens a linked item in place, goes back and finds a nested next step', () => {
  const approve = vi.fn();
  const onOpen = vi.fn();
  const onBack = vi.fn();
  render(
    <EntityRail
      isOpen
      onClose={vi.fn()}
      onBack={onBack}
      entityType='task'
      data={{
        identity,
        primary: { kind: 'item', title: 'Open release', onOpen },
        actions: [
          {
            id: 'status',
            type: 'submenu',
            label: 'Status',
            items: [
              {
                type: 'action',
                label: 'Approve',
                id: 'approve',
                onClick: approve,
              },
            ],
          },
        ],
        nextStep: 'approve',
      }}
    />
  );
  for (const [name, handler] of [
    ['Open release', onOpen],
    ['Back', onBack],
    ['Approve', approve],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name }));
    expect(handler).toHaveBeenCalledOnce();
  }
});

it('keeps the editor mounted on failed submission and retries in place', () => {
  const retry = vi.fn();
  const data: EntityRailEntityConfig = {
    identity,
    tabs: [
      {
        ...tab,
        sections: [{ kind: 'custom', content: <input aria-label='Draft' /> }],
      },
    ],
  };
  const rail = (
    <EntityRail entityType='add-release' data={data} isOpen onClose={vi.fn()} />
  );
  const { rerender } = render(rail);
  fireEvent.change(screen.getByLabelText('Draft'), {
    target: { value: 'Night Ferry' },
  });
  rerender(
    <EntityRail {...rail.props} saveState={{ status: 'failure', retry }} />
  );
  expect(screen.getByLabelText('Draft')).toHaveValue('Night Ferry');
  fireEvent.click(screen.getByText('Save Again'));
  expect(retry).toHaveBeenCalledOnce();
});
