import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { SidebarSearchRow } from './SidebarSearchRow';

const meta = {
  title: 'Shell/SidebarSearchRow',
  component: SidebarSearchRow,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story, context) => (
      <HeaderActionsProvider>
        <SidebarProvider defaultOpen>
          <div
            data-pen-sidebar=''
            data-collapsible={context.parameters.folded ? 'icon' : undefined}
            className={
              context.parameters.folded
                ? 'group w-(--sidebar-contextual-nav-width) bg-sidebar py-2'
                : 'group w-(--app-shell-sidebar-width) bg-sidebar py-2'
            }
            dir={context.parameters.dir}
          >
            <Story />
          </div>
        </SidebarProvider>
      </HeaderActionsProvider>
    ),
  ],
} satisfies Meta<typeof SidebarSearchRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every screen without a page filter: global search, same palette as ⌘K. */
export const Global: Story = {};

/** Folded rail: only the magnifier, on the icon column. */
export const Folded: Story = { parameters: { folded: true } };

function FilterDemo({ initial = '' }: { readonly initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <SidebarSearchRow
      search={{
        label: 'Filter tasks',
        placeholder: 'Filter tasks',
        value,
        onChange: setValue,
      }}
    />
  );
}

/** A page with a contextual list puts its filter in the same row. */
export const EmptyFilter: Story = { render: () => <FilterDemo /> };

export const LongContentFilter: Story = {
  render: () => <FilterDemo initial='First Frost pitch for the winter EP' />,
};

export const RtlGlobal: Story = { parameters: { dir: 'rtl' } };
