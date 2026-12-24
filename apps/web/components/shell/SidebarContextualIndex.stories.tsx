import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Bell, Home, ListChecks, MessageCircle } from 'lucide-react';
import { useState } from 'react';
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

function ContextualIndexDemo({ initialQuery = '' }: { initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const items = ITEMS.filter(item =>
    words.every(word => item.toLowerCase().includes(word))
  );
  return (
    <div className='flex h-[480px] w-[244px] flex-col bg-base [--sidebar-width-icon:52px]'>
      <SidebarContextualIndex
        search={{
          label: 'Filter Tasks',
          placeholder: 'Filter tasks',
          value: query,
          onChange: setQuery,
        }}
        nav={<IconColumn />}
      >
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
    </div>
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
