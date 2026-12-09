import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect } from 'react';
import { NoirIonSpecimen, type NoirIonSpecimenProps } from './NoirIonSpecimen';

/**
 * Noir Ion anchors are declared under `:root.dark`. Storybook must put
 * `dark` on <html> so product tokens resolve (not a nested .dark wrapper).
 */
function DarkRootDecorator({ children }: { readonly children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    const hadDark = root.classList.contains('dark');
    root.classList.add('dark');
    return () => {
      if (!hadDark) root.classList.remove('dark');
    };
  }, []);
  return children;
}

const meta = {
  title: 'Design System/Noir Ion Specimen',
  component: NoirIonSpecimen,
  args: { longTokenNames: false, dir: 'ltr' as const },
  parameters: {
    layout: 'fullscreen',
    backgrounds: { default: 'dark' },
  },
  decorators: [
    Story => (
      <DarkRootDecorator>
        <Story />
      </DarkRootDecorator>
    ),
  ],
} satisfies Meta<NoirIonSpecimenProps>;

export default meta;
type Story = StoryObj<NoirIonSpecimenProps>;

/** Full elevation, accent, table/selection, and primary-action reference. */
export const Default: Story = {};

/** Production-length token names beside each swatch role. */
export const LongContent: Story = { args: { longTokenNames: true } };

/** Right-to-left pass: labels and table mirror without physical alignment. */
export const Rtl: Story = { args: { dir: 'rtl' } };
