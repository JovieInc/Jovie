import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Settings, Star } from 'lucide-react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CommonDropdown } from './common-dropdown';
import type { CommonDropdownItem } from './common-dropdown-types';

const capturedDropdownContentProps = vi.hoisted(
  () => [] as Array<Record<string, unknown>>
);
const capturedContextContentProps = vi.hoisted(
  () => [] as Array<Record<string, unknown>>
);

vi.mock('@radix-ui/react-dropdown-menu', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@radix-ui/react-dropdown-menu')>();
  const RecordingContent = React.forwardRef<
    React.ComponentRef<typeof actual.Content>,
    React.ComponentPropsWithoutRef<typeof actual.Content>
  >((props, ref) => {
    capturedDropdownContentProps.push(props as Record<string, unknown>);
    return <actual.Content ref={ref} {...props} />;
  });
  RecordingContent.displayName = 'RecordingDropdownContent';
  return { ...actual, Content: RecordingContent };
});

vi.mock('@radix-ui/react-context-menu', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@radix-ui/react-context-menu')>();
  const RecordingContent = React.forwardRef<
    React.ComponentRef<typeof actual.Content>,
    React.ComponentPropsWithoutRef<typeof actual.Content>
  >((props, ref) => {
    capturedContextContentProps.push(props as Record<string, unknown>);
    return <actual.Content ref={ref} {...props} />;
  });
  RecordingContent.displayName = 'RecordingContextContent';
  return { ...actual, Content: RecordingContent };
});

// Basic action items for testing
const basicItems: CommonDropdownItem[] = [
  { type: 'action', id: 'edit', label: 'Edit', onClick: vi.fn() },
  { type: 'separator', id: 'sep-1' },
  {
    type: 'action',
    id: 'delete',
    label: 'Delete',
    onClick: vi.fn(),
    variant: 'destructive',
  },
];

describe('CommonDropdown', () => {
  it('returns keyboard focus and retains distinct targets when moving between root menus', async () => {
    const user = userEvent.setup();
    const rowAction = vi.fn();
    const inspectorAction = vi.fn();
    render(
      <>
        <CommonDropdown
          trigger={<button type='button'>Jovie row</button>}
          items={[
            {
              type: 'action',
              id: 'view',
              label: 'View Details',
              onClick: rowAction,
            },
          ]}
        />
        <CommonDropdown
          trigger={<button type='button'>Tidal inspector</button>}
          items={[
            {
              type: 'action',
              id: 'view',
              label: 'View Details',
              onClick: inspectorAction,
            },
          ]}
        />
      </>
    );
    const row = screen.getByRole('button', { name: 'Jovie row' });
    await user.click(row);
    await user.keyboard('{Escape}');
    expect(row).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Tidal inspector' }));
    await user.click(screen.getByRole('menuitem', { name: 'View Details' }));
    expect(inspectorAction).toHaveBeenCalledOnce();
    expect(rowAction).not.toHaveBeenCalled();
    await user.click(row);
    await user.click(screen.getByRole('menuitem', { name: 'View Details' }));
    expect(rowAction).toHaveBeenCalledOnce();
    expect(inspectorAction).toHaveBeenCalledOnce();
  });
  it('flattens deep menus into a searchable chooser while preserving disabled policy', async () => {
    const choose = vi.fn();
    const blocked = vi.fn();
    render(
      <CommonDropdown
        open
        items={[
          {
            type: 'submenu',
            id: 'share',
            label: 'Share',
            items: [
              {
                type: 'submenu',
                id: 'export',
                label: 'Export',
                items: [
                  { type: 'action', id: 'csv', label: 'CSV', onClick: choose },
                ],
              },
            ],
          },
          {
            type: 'submenu',
            id: 'private',
            label: 'Private',
            disabled: true,
            items: [
              {
                type: 'action',
                id: 'blocked',
                label: 'Export',
                onClick: blocked,
              },
            ],
          },
        ]}
      />
    );
    expect(screen.getByPlaceholderText('Search...')).toHaveValue('');
    const disabled = screen.getByRole('menuitem', { name: 'Private › Export' });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(disabled);
    expect(blocked).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'Share › Export › CSV' })
    );
    expect(choose).toHaveBeenCalledOnce();
  });
  it('offers search for every action in a large group without dropping the last action', async () => {
    const user = userEvent.setup();
    const lastAction = vi.fn();
    const items: CommonDropdownItem[] = Array.from(
      { length: 13 },
      (_, index) => ({
        type: 'action',
        id: `action-${index}`,
        label: `Action ${index}`,
        onClick: index === 12 ? lastAction : vi.fn(),
      })
    );
    render(<CommonDropdown items={items} open />);
    const search = screen.getByPlaceholderText('Search...');
    await user.type(search, 'Action 12');
    await user.click(screen.getByRole('menuitem', { name: 'Action 12' }));
    expect(lastAction).toHaveBeenCalledOnce();
  });
  describe('Far-edge placement (deliberate-red regression)', () => {
    it('keeps dropdown and context surfaces inside the viewport collision gutter', () => {
      const dropdown = render(
        <CommonDropdown items={basicItems} open={true} />
      );
      expect(capturedDropdownContentProps.at(-1)?.collisionPadding).toBe(8);
      dropdown.unmount();

      render(
        <CommonDropdown items={basicItems} variant='context'>
          <div data-testid='collision-context-area'>Right click me</div>
        </CommonDropdown>
      );

      fireEvent.contextMenu(screen.getByTestId('collision-context-area'));
      expect(capturedContextContentProps.at(-1)?.collisionPadding).toBe(8);
      // Below the pointer, so Radix shifts it sideways onto a phone screen.
      expect(capturedContextContentProps.at(-1)).toMatchObject({
        side: 'bottom',
        align: 'start',
      });
    });
  });

  describe('Default Trigger', () => {
    it('forwards the field id and focus ref to the selected label trigger', () => {
      const ref = React.createRef<HTMLButtonElement>();
      render(
        <CommonDropdown
          items={basicItems}
          defaultTriggerType='select'
          selectTriggerLabel='Wild Iris'
          selectTriggerId='recording'
          selectTriggerRef={ref}
          aria-label='Recording'
        />
      );
      const trigger = screen.getByRole('button', { name: 'Recording' });
      expect(trigger).toHaveTextContent('Wild Iris');
      expect(trigger).toHaveAttribute('id', 'recording');
      expect(ref.current).toBe(trigger);
    });
    it.each([
      ['default button', {}, 'More actions'],
      ['select-style', { defaultTriggerType: 'select' }, 'Open dropdown'],
      ['custom label', { 'aria-label': 'Custom actions' }, 'Custom actions'],
      ['custom', { trigger: <button type='button'>Custom</button> }, 'Custom'],
    ] as const)('renders the %s trigger', (_kind, props, name) => {
      render(<CommonDropdown items={basicItems} {...props} />);
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
      if ('defaultTriggerType' in props)
        expect(screen.getByText('Select...')).toBeInTheDocument();
    });
  });

  describe('Opening and Closing', () => {
    it('opens on trigger click', async () => {
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={basicItems} />);

      await user.click(screen.getByRole('button', { name: 'More actions' }));

      await waitFor(() => {
        expect(screen.getByRole('menu')).toBeInTheDocument();
      });
    });

    it('shows items when open', async () => {
      render(<CommonDropdown items={basicItems} open={true} />);

      await waitFor(() => {
        expect(screen.getByText('Edit')).toBeInTheDocument();
        expect(screen.getByText('Delete')).toBeInTheDocument();
      });
    });

    it('works in controlled mode', () => {
      const onOpenChange = vi.fn();
      const { rerender } = render(
        <CommonDropdown
          items={basicItems}
          open={false}
          onOpenChange={onOpenChange}
        />
      );
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();

      rerender(
        <CommonDropdown
          items={basicItems}
          open={true}
          onOpenChange={onOpenChange}
        />
      );
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('calls onOpenChange when trigger is clicked', async () => {
      const onOpenChange = vi.fn();
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={basicItems} onOpenChange={onOpenChange} />);

      await user.click(screen.getByRole('button', { name: 'More actions' }));
      expect(onOpenChange).toHaveBeenCalledWith(true);
    });

    it('keeps the document body interactive when modal is disabled', () => {
      render(<CommonDropdown items={basicItems} open={true} modal={false} />);

      expect(document.body.style.pointerEvents).not.toBe('none');
    });
  });

  describe('Action Items', () => {
    it('renders action items', () => {
      render(<CommonDropdown items={basicItems} open={true} />);
      expect(screen.getByText('Edit')).toBeInTheDocument();
      expect(screen.getByText('Delete')).toBeInTheDocument();
    });

    it('calls onClick when action item is clicked', async () => {
      const onClick = vi.fn();
      const items: CommonDropdownItem[] = [
        { type: 'action', id: 'edit', label: 'Edit', onClick },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      await user.click(screen.getByText('Edit'));
      expect(onClick).toHaveBeenCalled();
    });

    it('renders item with icon', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'settings',
          label: 'Settings',
          icon: Settings,
          onClick: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(screen.getByText('Settings')).toBeInTheDocument();
    });

    it('renders item with badge', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'notifications',
          label: 'Notifications',
          badge: { text: '5' },
          onClick: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(screen.getByText('5')).toBeInTheDocument();
    });

    it('renders item with subText', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'profile',
          label: 'Profile',
          subText: 'user@test.com',
          onClick: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(screen.getByText('user@test.com')).toHaveClass(
        'text-2xs',
        'text-(--linear-text-secondary)'
      );
    });

    it('renders item with shortcut', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'copy',
          label: 'Copy',
          shortcut: '⌘C',
          onClick: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      const shortcut = screen.getByText('⌘C');
      expect(shortcut.tagName).toBe('KBD');
      expect(shortcut.nextElementSibling).toBeNull();
    });

    it('renders disabled items', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'disabled',
          label: 'Disabled Item',
          onClick: vi.fn(),
          disabled: true,
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      const item = screen
        .getByText('Disabled Item')
        .closest('[role="menuitem"]');
      expect(item).toHaveAttribute('data-disabled');
      expect(item?.className).toContain('data-[disabled]:cursor-not-allowed');
    });

    it('renders selected action state with a trailing check', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'selected',
          label: 'Selected Item',
          onClick: vi.fn(),
          selected: true,
        },
        {
          type: 'action',
          label: 'Other',
          id: 'other',
          shortcut: '⌘U',
          onClick: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);

      const item = screen
        .getByText('Selected Item')
        .closest('[role="menuitem"]');

      expect(item).toHaveAttribute('data-selected', 'true');
      expect(screen.getByText('⌘U').nextElementSibling).toHaveAttribute(
        'data-slot',
        'menu-check'
      );
      expect(
        item?.querySelector('span.ms-auto .lucide-check')
      ).toBeInTheDocument();
      expect(item?.className).not.toContain(
        'data-[selected=true]:bg-surface-hover'
      );
    });

    it('renders danger state as a destructive item variant', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'danger',
          label: 'Remove Access',
          onClick: vi.fn(),
          state: 'danger',
        },
      ];
      render(<CommonDropdown items={items} open={true} />);

      const item = screen
        .getByText('Remove Access')
        .closest('[role="menuitem"]');

      expect(item).toHaveAttribute('data-menu-variant', 'danger');
    });

    it('renders trailing custom content and descriptions', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'details',
          label: 'Detailed Item',
          description: 'Secondary context',
          trailing: <span data-testid='custom-trailing'>Live</span>,
          onClick: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);

      expect(screen.getByText('Secondary context')).toBeInTheDocument();
      expect(screen.getByTestId('custom-trailing')).toBeInTheDocument();
    });

    it('prevents loading action selection', async () => {
      const onClick = vi.fn();
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'loading',
          label: 'Syncing',
          loading: true,
          onClick,
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      const item = screen.getByRole('menuitem', { name: 'Syncing' });
      expect(item).toHaveAttribute('data-disabled');

      await user.click(screen.getByText('Syncing'));
      expect(onClick).not.toHaveBeenCalled();
    });

    it('keeps the menu open when closeOnSelect is false', async () => {
      const onClick = vi.fn();
      const onOpenChange = vi.fn();
      const items: CommonDropdownItem[] = [
        {
          type: 'action',
          id: 'pin',
          label: 'Pin',
          closeOnSelect: false,
          onClick,
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown items={items} open={true} onOpenChange={onOpenChange} />
      );

      await user.click(screen.getByText('Pin'));

      expect(onClick).toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
    });
  });

  describe('Separators', () => {
    it('renders separators', () => {
      render(<CommonDropdown items={basicItems} open={true} />);
      const separators = screen.getAllByRole('separator');
      expect(separators.length).toBeGreaterThan(0);
    });

    it('normalizes leading, repeated, and trailing separators before rendering', () => {
      const items: CommonDropdownItem[] = [
        { type: 'separator', id: 'leading' },
        { type: 'action', id: 'edit', label: 'Edit', onClick: vi.fn() },
        { type: 'separator', id: 'section-a' },
        { type: 'separator', id: 'section-b' },
        { type: 'action', id: 'delete', label: 'Delete', onClick: vi.fn() },
        { type: 'separator', id: 'trailing' },
      ];

      render(<CommonDropdown items={items} open={true} />);

      const menu = screen.getByRole('menu');
      expect(screen.getAllByRole('separator')).toHaveLength(1);
      expect(
        Array.from(menu.children).map(child => child.getAttribute('role'))
      ).toEqual(['menuitem', 'separator', 'menuitem']);
    });
  });

  describe('Labels', () => {
    it('renders label items', () => {
      const items: CommonDropdownItem[] = [
        { type: 'label', id: 'label-1', label: 'Section Header' },
        { type: 'action', id: 'item-1', label: 'Item 1', onClick: vi.fn() },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(screen.getByText('Section Header')).toBeInTheDocument();
    });

    it('renders label with inset', () => {
      const items: CommonDropdownItem[] = [
        { type: 'label', id: 'label-1', label: 'Inset Label', inset: true },
      ];
      render(<CommonDropdown items={items} open={true} />);
      const label = screen.getByText('Inset Label');
      expect(label.className).toContain('ps-10');
    });
  });

  describe('Checkbox Items', () => {
    it('renders checkbox items', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'checkbox',
          id: 'cb-1',
          label: 'Show Toolbar',
          checked: false,
          onCheckedChange: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(
        screen.getByRole('menuitemcheckbox', { name: 'Show Toolbar' })
      ).toBeInTheDocument();
    });

    it('renders checked checkbox', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'checkbox',
          id: 'cb-1',
          label: 'Show Toolbar',
          checked: true,
          onCheckedChange: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(screen.getByRole('menuitemcheckbox')).toHaveAttribute(
        'data-state',
        'checked'
      );
      expect(screen.getByRole('menuitemcheckbox').className).not.toContain(
        'data-[state=checked]:bg-surface-hover'
      );
    });

    it('calls onCheckedChange when toggled', async () => {
      const onCheckedChange = vi.fn();
      const items: CommonDropdownItem[] = [
        {
          type: 'checkbox',
          id: 'cb-1',
          label: 'Show Toolbar',
          checked: false,
          onCheckedChange,
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      await user.click(screen.getByRole('menuitemcheckbox'));
      expect(onCheckedChange).toHaveBeenCalledWith(true);
    });

    it('renders checkbox description and count', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'checkbox',
          id: 'cb-1',
          label: 'Labels',
          description: 'Show release labels',
          checked: false,
          count: 12,
          onCheckedChange: vi.fn(),
        },
      ];
      render(<CommonDropdown items={items} open={true} />);

      expect(screen.getByText('Show release labels')).toBeInTheDocument();
      expect(screen.getByText('12')).toBeInTheDocument();
    });
  });

  describe('Radio Groups', () => {
    it('renders radio group items', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'radio',
          id: 'rg-1',
          value: 'small',
          onValueChange: vi.fn(),
          items: [
            { id: 'r-1', label: 'Small', value: 'small' },
            { id: 'r-2', label: 'Medium', value: 'medium' },
            { id: 'r-3', label: 'Large', value: 'large' },
          ],
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(
        screen.getByRole('menuitemradio', { name: 'Small' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('menuitemradio', { name: 'Medium' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('menuitemradio', { name: 'Large' })
      ).toBeInTheDocument();
    });

    it('shows selected radio item', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'radio',
          id: 'rg-1',
          value: 'medium',
          onValueChange: vi.fn(),
          items: [
            { id: 'r-1', label: 'Small', value: 'small' },
            { id: 'r-2', label: 'Medium', value: 'medium' },
          ],
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(
        screen.getByRole('menuitemradio', { name: 'Small' })
      ).toHaveAttribute('data-state', 'unchecked');
      expect(
        screen.getByRole('menuitemradio', { name: 'Medium' })
      ).toHaveAttribute('data-state', 'checked');
      expect(
        screen.getByRole('menuitemradio', { name: 'Medium' }).className
      ).not.toContain('data-[state=checked]:bg-surface-hover');
    });
  });

  describe('Custom Items', () => {
    it('renders custom items', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'custom',
          id: 'custom-1',
          render: () => <div data-testid='custom-content'>Custom Content</div>,
        },
      ];
      render(<CommonDropdown items={items} open={true} />);
      expect(screen.getByTestId('custom-content')).toBeInTheDocument();
      expect(screen.getByText('Custom Content')).toBeInTheDocument();
    });
  });

  describe('Action Rows', () => {
    it('keeps sibling actions in one row and in roving-focus order', async () => {
      const user = userEvent.setup({ delay: null });
      const firstAction = vi.fn();
      const secondAction = vi.fn();
      const items: CommonDropdownItem[] = [
        {
          type: 'action-row',
          id: 'identity-help',
          className: 'grid grid-cols-[minmax(0,1fr)_auto]',
          items: [
            {
              type: 'action',
              id: 'identity',
              label: 'Open Profile',
              content: <span>Adele Adkins</span>,
              onClick: firstAction,
            },
            {
              type: 'action',
              id: 'help',
              label: 'Help',
              onClick: secondAction,
            },
          ],
        },
        {
          type: 'action',
          id: 'settings',
          label: 'Settings',
          onClick: vi.fn(),
        },
      ];

      render(<CommonDropdown items={items} />);
      await user.click(screen.getByRole('button', { name: 'More actions' }));

      const row = document.querySelector<HTMLElement>(
        '[data-menu-action-row="identity-help"]'
      );
      expect(row).not.toBeNull();
      expect(row).toHaveClass('grid', 'grid-cols-[minmax(0,1fr)_auto]');
      expect(row?.querySelectorAll('[role="menuitem"]')).toHaveLength(2);

      const profileItem = screen.getByRole('menuitem', {
        name: 'Open Profile',
      });
      const helpItem = screen.getByRole('menuitem', { name: 'Help' });

      await user.keyboard('{ArrowDown}');
      expect(profileItem).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(helpItem).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(secondAction).toHaveBeenCalledOnce();
    });

    it('filters actions within a shared row', async () => {
      const user = userEvent.setup({ delay: null });
      const items: CommonDropdownItem[] = [
        {
          type: 'action-row',
          id: 'identity-help',
          items: [
            {
              type: 'action',
              id: 'identity',
              label: 'Open Profile',
              onClick: vi.fn(),
            },
            {
              type: 'action',
              id: 'help',
              label: 'Help',
              onClick: vi.fn(),
            },
          ],
        },
        {
          type: 'action',
          id: 'settings',
          label: 'Settings',
          onClick: vi.fn(),
        },
      ];

      render(
        <CommonDropdown
          items={items}
          searchable
          searchPlaceholder='Search actions'
        />
      );
      await user.click(screen.getByRole('button', { name: 'More actions' }));
      await user.type(
        screen.getByRole('textbox', { name: 'Search actions' }),
        'help'
      );

      expect(
        screen.getByRole('menuitem', { name: 'Help' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Open Profile' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Settings' })
      ).not.toBeInTheDocument();
    });
  });

  describe('Loading State', () => {
    it('shows loading spinner when isLoading is true', () => {
      render(
        <CommonDropdown items={basicItems} open={true} isLoading={true} />
      );
      const menu = screen.getByRole('menu');
      expect(menu).toHaveAttribute('data-motion', 'fade');
      expect(menu).toHaveAttribute('data-slot', 'common-dropdown-content');
      expect(menu).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByRole('status')).toHaveTextContent(
        'Loading menu items'
      );
      // Items should not be rendered
      expect(screen.queryByText('Edit')).not.toBeInTheDocument();
    });
  });

  describe('Empty State', () => {
    it.each([
      [undefined, 'No items found'],
      ['Nothing to see here', 'Nothing to see here'],
    ])('shows the empty message (%s)', (emptyMessage, text) => {
      render(
        <CommonDropdown items={[]} open={true} emptyMessage={emptyMessage} />
      );
      expect(screen.getByRole('status')).toHaveTextContent(text);
    });
  });

  describe('Direction', () => {
    it('passes dir to the dropdown and context menu primitives', () => {
      const { unmount } = render(
        <CommonDropdown items={basicItems} open={true} dir='rtl' />
      );
      expect(screen.getByRole('menu')).toHaveAttribute('dir', 'rtl');
      unmount();

      render(
        <CommonDropdown variant='context' items={basicItems} dir='rtl'>
          <div>Row</div>
        </CommonDropdown>
      );
      fireEvent.contextMenu(screen.getByText('Row'));
      expect(screen.getByRole('menu')).toHaveAttribute('dir', 'rtl');
    });
  });

  describe('Searchable', () => {
    it('focuses the search input when the menu opens', async () => {
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={basicItems} searchable={true} />);

      await user.click(screen.getByRole('button', { name: 'More actions' }));

      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search...')).toHaveFocus();
      });
    });

    it('presents a searchable surface as a group holding the items menu', () => {
      render(
        <CommonDropdown items={basicItems} open={true} searchable={true} />
      );
      // A text input is not an allowed role="menu" child (axe
      // aria-required-children): input in the group, items in the inner menu.
      const input = screen.getByPlaceholderText('Search...');
      const group = input.closest('[role="group"]');
      // axe aria-allowed-attr: orientation is not allowed on role="group".
      expect(group?.hasAttribute('aria-orientation')).toBe(false);
      expect(input.closest('[role="menu"]')).toBeNull();
      expect(group?.querySelector('[role="menuitem"]')).not.toBeNull();
    });

    // A text input is not an allowed role="menu" child (axe
    // aria-required-children): the searchable surface presents as a group
    // and the item rows stay in an inner menu.
    it('renders custom search placeholder', () => {
      render(
        <CommonDropdown
          items={basicItems}
          open={true}
          searchable={true}
          searchPlaceholder='Find items...'
        />
      );
      expect(screen.getByPlaceholderText('Find items...')).toBeInTheDocument();
    });

    it('filters items based on search query', async () => {
      const items: CommonDropdownItem[] = [
        { type: 'action', id: 'edit', label: 'Edit', onClick: vi.fn() },
        { type: 'action', id: 'delete', label: 'Delete', onClick: vi.fn() },
        { type: 'action', id: 'copy', label: 'Copy', onClick: vi.fn() },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} searchable={true} />);

      await user.type(screen.getByPlaceholderText('Search...'), 'Ed');

      await waitFor(() => {
        expect(screen.getByText('Edit')).toBeInTheDocument();
        expect(screen.queryByText('Copy')).not.toBeInTheDocument();
      });
    });

    it('removes section labels when their section has no matching items', async () => {
      const items: CommonDropdownItem[] = [
        { type: 'label', id: 'people-label', label: 'People' },
        { type: 'action', id: 'owner', label: 'Owner', onClick: vi.fn() },
        { type: 'separator', id: 'section-break' },
        { type: 'label', id: 'actions-label', label: 'Actions' },
        { type: 'action', id: 'archive', label: 'Archive', onClick: vi.fn() },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} searchable={true} />);

      await user.type(screen.getByPlaceholderText('Search...'), 'archive');

      await waitFor(() => {
        expect(screen.getByText('Actions')).toBeInTheDocument();
        expect(screen.getByText('Archive')).toBeInTheDocument();
        expect(screen.queryByText('People')).not.toBeInTheDocument();
        expect(screen.queryByText('Owner')).not.toBeInTheDocument();
      });
    });

    it('shows empty state when search has no results', async () => {
      const items: CommonDropdownItem[] = [
        { type: 'action', id: 'edit', label: 'Edit', onClick: vi.fn() },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} searchable={true} />);

      await user.type(screen.getByPlaceholderText('Search...'), 'zzzzz');

      await waitFor(() => {
        expect(screen.getByText('No items found')).toBeInTheDocument();
      });
    });

    it('calls onSearch callback', async () => {
      const onSearch = vi.fn();
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown
          items={basicItems}
          open={true}
          searchable={true}
          onSearch={onSearch}
        />
      );

      await user.type(screen.getByPlaceholderText('Search...'), 'test');

      await waitFor(() => {
        expect(onSearch).toHaveBeenCalled();
      });
    });

    it('calls onSearchChange when clearing search', async () => {
      const onSearchChange = vi.fn();
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown
          items={basicItems}
          open={true}
          searchable={true}
          onSearchChange={onSearchChange}
        />
      );

      await user.type(screen.getByPlaceholderText('Search...'), 'edit');
      await user.click(screen.getByRole('button', { name: 'Clear search' }));

      expect(onSearchChange).toHaveBeenLastCalledWith('');
      expect(screen.getByPlaceholderText('Search...')).toHaveFocus();
    });

    it('preserves legacy onSearch for non-empty queries only', async () => {
      const onSearch = vi.fn();
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown
          items={basicItems}
          open={true}
          searchable={true}
          onSearch={onSearch}
        />
      );

      await user.type(screen.getByPlaceholderText('Search...'), 'edit');
      await user.click(screen.getByRole('button', { name: 'Clear search' }));

      expect(onSearch).toHaveBeenCalledWith('edit');
      expect(onSearch).not.toHaveBeenCalledWith('');
    });

    it('lets Escape clear search before dismissing the menu', async () => {
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={basicItems} searchable={true} />);

      await user.click(screen.getByRole('button', { name: 'More actions' }));
      await user.type(screen.getByPlaceholderText('Search...'), 'edit');
      await waitFor(() => {
        expect(screen.getByPlaceholderText('Search...')).toHaveValue('edit');
      });

      fireEvent.keyDown(screen.getByPlaceholderText('Search...'), {
        key: 'Escape',
      });
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Search...')).toHaveValue('');

      fireEvent.keyDown(screen.getByPlaceholderText('Search...'), {
        key: 'Escape',
      });

      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      });
    });

    it('lets menu navigation keys leave the search field', async () => {
      const onClick = vi.fn();
      const items: CommonDropdownItem[] = [
        { type: 'action', id: 'edit', label: 'Edit', onClick },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} searchable={true} />);

      await user.click(screen.getByRole('button', { name: 'More actions' }));
      const input = screen.getByPlaceholderText('Search...');
      await user.type(input, 'edit');

      await user.keyboard('{ArrowDown}');
      await user.keyboard('{Enter}');

      expect(onClick).toHaveBeenCalled();
    });

    it('only reports one empty search value when a controlled menu closes', async () => {
      const onSearchChange = vi.fn();
      const user = userEvent.setup({ delay: null });
      const { rerender } = render(
        <CommonDropdown
          items={basicItems}
          open={true}
          searchable={true}
          onSearchChange={onSearchChange}
        />
      );

      await user.type(screen.getByPlaceholderText('Search...'), 'edit');
      onSearchChange.mockClear();

      rerender(
        <CommonDropdown
          items={basicItems}
          open={false}
          searchable={true}
          onSearchChange={onSearchChange}
        />
      );

      await waitFor(() => {
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      });

      expect(
        onSearchChange.mock.calls.filter(([query]) => query === '')
      ).toHaveLength(1);
    });

    it('uses custom filters for radio item search', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'radio',
          id: 'density',
          value: 'comfortable',
          onValueChange: vi.fn(),
          items: [
            { id: 'compact', label: 'Compact', value: 'density-compact' },
            {
              id: 'comfortable',
              label: 'Comfortable',
              value: 'density-comfortable',
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown
          items={items}
          open={true}
          searchable={true}
          filterItem={(item, query) =>
            item.type === 'radio'
              ? item.value === query
              : item.label.toLowerCase().includes(query)
          }
        />
      );

      await user.type(
        screen.getByPlaceholderText('Search...'),
        'density-compact'
      );

      await waitFor(() => {
        expect(screen.getByText('Compact')).toBeInTheDocument();
        expect(screen.queryByText('Comfortable')).not.toBeInTheDocument();
      });
    });

    it('keeps matching submenu branches during recursive search', async () => {
      const items: CommonDropdownItem[] = [
        { type: 'action', id: 'archive', label: 'Archive', onClick: vi.fn() },
        {
          type: 'submenu',
          id: 'share',
          label: 'Share',
          icon: Star,
          items: [
            {
              type: 'action',
              id: 'spotify',
              label: 'Spotify',
              onClick: vi.fn(),
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown
          items={items}
          open={true}
          searchable={true}
          searchMode='recursive'
        />
      );

      await user.type(screen.getByPlaceholderText('Search...'), 'spotify');

      await waitFor(() => {
        expect(screen.getByText('Share')).toBeInTheDocument();
        expect(screen.queryByText('Archive')).not.toBeInTheDocument();
      });
    });

    it('keeps submenu descendants when the submenu label matches', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'share',
          label: 'Share',
          items: [
            {
              type: 'action',
              id: 'spotify',
              label: 'Spotify',
              onClick: vi.fn(),
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown
          items={items}
          open={true}
          searchable={true}
          searchMode='recursive'
        />
      );

      await user.type(screen.getByPlaceholderText('Search...'), 'share');
      await user.hover(screen.getByText('Share'));

      await waitFor(() => {
        expect(screen.getByText('Spotify')).toBeInTheDocument();
        expect(screen.queryByText('No items found')).not.toBeInTheDocument();
      });
    });

    it('uses submenu-local filters when matching recursive branches', async () => {
      const items: CommonDropdownItem[] = [
        { type: 'action', id: 'archive', label: 'Archive', onClick: vi.fn() },
        {
          type: 'submenu',
          id: 'platforms',
          label: 'Platforms',
          filterItem: (item, query) =>
            item.id === 'platforms' && query === 'destinations',
          items: [
            {
              type: 'action',
              id: 'spotify',
              label: 'Spotify',
              onClick: vi.fn(),
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown
          items={items}
          open={true}
          searchable={true}
          searchMode='recursive'
        />
      );

      await user.type(screen.getByPlaceholderText('Search...'), 'destinations');

      await waitFor(() => {
        expect(screen.getByText('Platforms')).toBeInTheDocument();
        expect(screen.queryByText('Archive')).not.toBeInTheDocument();
      });
    });
  });

  describe('Submenus', () => {
    it('projects nested menus to searchable leaf actions', () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'share',
          label: 'Share',
          items: [
            {
              type: 'submenu',
              id: 'social',
              label: 'Social',
              items: [
                {
                  type: 'action',
                  id: 'copy-link',
                  label: 'Copy Link',
                  onClick: vi.fn(),
                },
              ],
            },
          ],
        },
      ];

      render(<CommonDropdown items={items} open={true} />);

      expect(
        screen.getByRole('menuitem', { name: 'Share › Social › Copy Link' })
      ).toBeInTheDocument();
    });

    it('opens a searchable submenu and filters child items', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'platforms',
          label: 'Platforms',
          searchable: true,
          searchPlaceholder: 'Search Platforms',
          items: [
            {
              type: 'action',
              id: 'spotify',
              label: 'Spotify',
              onClick: vi.fn(),
            },
            {
              type: 'action',
              id: 'apple',
              label: 'Apple Music',
              onClick: vi.fn(),
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      await user.hover(screen.getByText('Platforms'));

      await waitFor(() => {
        expect(
          screen.getByPlaceholderText('Search Platforms')
        ).toBeInTheDocument();
      });

      fireEvent.change(screen.getByPlaceholderText('Search Platforms'), {
        target: { value: 'apple' },
      });

      await waitFor(() => {
        expect(screen.getByText('Apple Music')).toBeInTheDocument();
        expect(screen.queryByText('Spotify')).not.toBeInTheDocument();
      });
    });

    it('renders submenu loading and empty states', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'loading',
          label: 'Loading Group',
          searchable: true,
          isLoading: true,
          items: [],
        },
        {
          type: 'submenu',
          id: 'empty',
          label: 'Empty Group',
          searchable: true,
          emptyMessage: 'No child items',
          items: [],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      await user.hover(screen.getByText('Loading Group'));
      await waitFor(() => {
        expect(screen.getByRole('menu')).toBeInTheDocument();
      });

      await user.hover(screen.getByText('Empty Group'));
      await waitFor(() => {
        expect(screen.getByText('No child items')).toBeInTheDocument();
      });
    });

    it('keeps only one sibling submenu open at a time', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'share',
          label: 'Share',
          items: [
            {
              type: 'action',
              id: 'copy-link',
              label: 'Copy Link',
              onClick: vi.fn(),
            },
          ],
        },
        {
          type: 'submenu',
          id: 'metadata',
          label: 'Copy Metadata',
          items: [
            {
              type: 'action',
              id: 'copy-isrc',
              label: 'Copy ISRC',
              onClick: vi.fn(),
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      await user.click(screen.getByRole('menuitem', { name: 'Share' }));

      await waitFor(() => {
        expect(screen.getByText('Copy Link')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('menuitem', { name: 'Copy Metadata' }));

      await waitFor(() => {
        expect(screen.getByText('Copy ISRC')).toBeInTheDocument();
        expect(screen.queryByText('Copy Link')).not.toBeInTheDocument();
      });
    });

    it('keeps only one context-menu sibling submenu open at a time', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'share',
          label: 'Share',
          items: [
            {
              type: 'action',
              id: 'copy-link',
              label: 'Copy Link',
              onClick: vi.fn(),
            },
          ],
        },
        {
          type: 'submenu',
          id: 'metadata',
          label: 'Copy Metadata',
          items: [
            {
              type: 'action',
              id: 'copy-isrc',
              label: 'Copy ISRC',
              onClick: vi.fn(),
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(
        <CommonDropdown items={items} variant='context'>
          <div data-testid='context-target'>Target</div>
        </CommonDropdown>
      );

      fireEvent.contextMenu(screen.getByTestId('context-target'));

      await user.click(screen.getByRole('menuitem', { name: 'Share' }));

      await waitFor(() => {
        expect(screen.getByText('Copy Link')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('menuitem', { name: 'Copy Metadata' }));

      await waitFor(() => {
        expect(screen.getByText('Copy ISRC')).toBeInTheDocument();
        expect(screen.queryByText('Copy Link')).not.toBeInTheDocument();
      });
    });

    it('switches between deep menu branches without creating nested overlays', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'share',
          label: 'Share',
          items: [
            {
              type: 'submenu',
              id: 'tracked-links',
              label: 'Tracked Links',
              items: [
                {
                  type: 'submenu',
                  id: 'facebook',
                  label: 'Facebook',
                  items: [
                    {
                      type: 'action',
                      id: 'facebook-post',
                      label: 'Facebook Post',
                      onClick: vi.fn(),
                    },
                  ],
                },
                {
                  type: 'submenu',
                  id: 'reddit',
                  label: 'Reddit',
                  items: [
                    {
                      type: 'action',
                      id: 'reddit-post',
                      label: 'Reddit Post',
                      onClick: vi.fn(),
                    },
                  ],
                },
              ],
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      const search = screen.getByPlaceholderText('Search...');
      await user.type(search, 'Facebook Post');
      expect(
        screen.getByRole('menuitem', {
          name: 'Share › Tracked Links › Facebook › Facebook Post',
        })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: /Reddit Post/ })
      ).not.toBeInTheDocument();
      await user.clear(search);
      await user.type(search, 'Reddit Post');
      expect(
        screen.getByRole('menuitem', {
          name: 'Share › Tracked Links › Reddit › Reddit Post',
        })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: /Facebook Post/ })
      ).not.toBeInTheDocument();
      expect(screen.getAllByRole('menu')).toHaveLength(1);
    });

    it('preserves leading slot structure for icon-less submenu rows', async () => {
      const items: CommonDropdownItem[] = [
        {
          type: 'submenu',
          id: 'share',
          label: 'Share',
          items: [
            {
              type: 'action',
              id: 'copy-link',
              label: 'Copy Link',
              onClick: vi.fn(),
            },
          ],
        },
      ];
      const user = userEvent.setup({ delay: null });
      render(<CommonDropdown items={items} open={true} />);

      const shareTrigger = screen.getByRole('menuitem', { name: 'Share' });
      const triggerLeadingSlot = shareTrigger.firstElementChild as HTMLElement;

      expect(triggerLeadingSlot.tagName).toBe('SPAN');
      expect(triggerLeadingSlot.className).toContain('h-4 w-4');
      expect(triggerLeadingSlot.querySelector('svg')).toBeNull();

      await user.hover(shareTrigger);

      await waitFor(() => {
        const submenuItem = screen.getByRole('menuitem', { name: 'Copy Link' });
        const submenuLeadingSlot = submenuItem.firstElementChild as HTMLElement;
        const submenuTrailingSlot = submenuItem.lastElementChild as HTMLElement;

        expect(submenuLeadingSlot.tagName).toBe('SPAN');
        expect(submenuLeadingSlot.className).toContain('h-4 w-4');
        expect(submenuLeadingSlot.querySelector('svg')).toBeNull();
        expect(submenuTrailingSlot.tagName).toBe('SPAN');
        expect(submenuTrailingSlot.className).toContain('min-w-4');
      });
    });
  });

  describe('Disabled State', () => {
    it('disables the trigger when disabled is true', () => {
      render(<CommonDropdown items={basicItems} disabled={true} />);
      expect(
        screen.getByRole('button', { name: 'More actions' })
      ).toBeDisabled();
    });
  });

  describe('Context Menu Variant', () => {
    it('renders context menu trigger with children', () => {
      render(
        <CommonDropdown items={basicItems} variant='context'>
          <div data-testid='context-area'>Right click me</div>
        </CommonDropdown>
      );
      expect(screen.getByTestId('context-area')).toBeInTheDocument();
    });

    it('opens on right-click', async () => {
      render(
        <CommonDropdown items={basicItems} variant='context'>
          <div data-testid='context-area'>Right click me</div>
        </CommonDropdown>
      );
      fireEvent.contextMenu(screen.getByTestId('context-area'));

      await waitFor(() => {
        expect(screen.getByText('Edit')).toBeInTheDocument();
      });
    });
  });

  it('uses the shared inset and row for actions', () => {
    render(<CommonDropdown items={basicItems} open />);
    expect(screen.getByRole('menu')).toHaveClass('p-1');
    expect(screen.getAllByRole('menuitem')[0]).toHaveClass(
      'min-h-8',
      'text-xs'
    );
  });

  describe('Styling', () => {
    it('applies contentClassName to menu content', () => {
      render(
        <CommonDropdown
          items={basicItems}
          open={true}
          contentClassName='custom-content'
        />
      );
      const menu = screen.getByRole('menu');
      expect(menu.className).toContain('custom-content');
    });

    it('applies triggerClassName to trigger', () => {
      render(
        <CommonDropdown items={basicItems} triggerClassName='custom-trigger' />
      );
      const trigger = screen.getByRole('button', { name: 'More actions' });
      expect(trigger.className).toContain('custom-trigger');
    });
  });

  describe('Accessibility', () => {
    it('has role menu for dropdown content', () => {
      render(<CommonDropdown items={basicItems} open={true} />);
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('items have role menuitem', () => {
      render(<CommonDropdown items={basicItems} open={true} />);
      const items = screen.getAllByRole('menuitem');
      expect(items.length).toBeGreaterThan(0);
    });
  });
});
