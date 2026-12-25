import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Bell, Home, ListChecks, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { SidebarContextualIndex } from './SidebarContextualIndex';

const ITEMS = [
  'Approve the pitch for First Frost',
  'Pick a cover for the live video',
  'Confirm the Copenhagen set time',
  'Reply to Anouk about the remix',
];

function IconColumn() {
  return (
    <nav aria-label='App' className='flex flex-col items-center gap-2 py-1'>
      {[MessageCircle, Home, ListChecks, Bell].map(Icon => (
        <span
          key={Icon.displayName}
          className='inline-flex size-8 items-center justify-center text-sidebar-item-icon'
        >
          <Icon className='size-4' aria-hidden='true' />
        </span>
      ))}
    </nav>
  );
}

function ContextualIndexDemo({
  initialQuery = '',
  items: allItems = ITEMS,
  dir,
}: {
  initialQuery?: string;
  items?: readonly string[];
  dir?: 'rtl';
}) {
  const [query, setQuery] = useState(initialQuery);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = allItems.filter(item =>
    words.every(word => item.toLowerCase().includes(word))
  );
  return (
    <SidebarProvider
      defaultOpen
      dir={dir}
      className='h-120 w-(--app-shell-sidebar-width) flex-col'
    >
      <SidebarContextualIndex
        search={{
          label: 'Filter Tasks',
          placeholder: 'Filter tasks',
          value: query,
          onChange: setQuery,
        }}
        nav={<IconColumn />}
      >
        {items.length === 0 ? (
          <p role='status' className='px-2 py-2 text-xs text-tertiary-token'>
            Nothing matches
          </p>
        ) : null}
        <ul className='py-1'>
          {items.map(item => (
            <li
              key={item}
              className='truncate px-2 py-2 text-app text-primary-token'
            >
              {item}
            </li>
          ))}
        </ul>
      </SidebarContextualIndex>
    </SidebarProvider>
  );
}

const meta = {
  title: 'Shell/SidebarContextualIndex',
  component: ContextualIndexDemo,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ContextualIndexDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A page's list beside the global icon column under one search row. */
export const Default: Story = {};

/** Filtering inline narrows the list and shows the clear control. */
export const Filtering: Story = { args: { initialQuery: 'first' } };

/** Empty: nothing matches the filter, and the list says so. */
export const Empty: Story = { args: { initialQuery: 'zzz' } };

/** Long content: a long title and a long list truncate and scroll. */
export const LongContent: Story = {
  args: {
    items: [
      'Confirm the Copenhagen set time with the promoter, the sound engineer, the lighting crew and the support act',
      ...Array.from(
        { length: 40 },
        (_, index) => `Check in with venue ${index + 1}`
      ),
    ],
  },
};

/** Right to left: the icon column and filter mirror without overflow. */
export const Rtl: Story = {
  args: {
    dir: 'rtl',
    items: ['تأكيد موعد الحفل في كوبنهاغن', 'اختيار غلاف الفيديو المباشر'],
  },
};
