import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { Toaster } from 'sonner';
import { expect, userEvent, within } from 'storybook/test';
import { ReleaseMetadata } from './ReleaseMetadata';
import metadataStories from './ReleaseMetadata.stories';

const { release: mockRelease } = metadataStories.args;

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl'>
      <Story />
    </div>
  );
}

const minimalRelease = {
  ...mockRelease,
  releaseDate: undefined,
  totalDurationMs: null,
  upc: null,
  primaryIsrc: null,
  label: null,
  distributor: null,
  genres: [],
  copyrightLine: null,
  spotifyPopularity: null,
};

const meta = {
  title: 'Organisms/ReleaseSidebar/ReleaseMetadata States',
  component: ReleaseMetadata,
  args: { release: mockRelease },
} satisfies Meta<typeof ReleaseMetadata>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyOptionalMetadata: Story = {
  args: { release: minimalRelease },
};

export const PartialMetadata: Story = {
  args: { release: { ...minimalRelease, label: 'North Star Records' } },
};

export const LongContent: Story = {
  args: {
    release: {
      ...mockRelease,
      label: 'North Star Independent Recording and Distribution Cooperative',
    },
  },
};

export const RtlMetadata: Story = {
  args: { release: { ...mockRelease, label: 'تسجيلات نجمة الشمال' } },
  decorators: [RtlFrame],
};

function ToastFrame(Story: () => ReactNode) {
  return (
    <>
      <Story />
      <Toaster />
    </>
  );
}

export const ErrorSavingLabel: Story = {
  decorators: [ToastFrame],
  args: {
    isEditable: true,
    onSaveMetadata: async function rejectSave() {
      throw new Error('Could not save release metadata');
    },
  },
  play: async function showSaveError({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /^Edit Label:/ }));
    const label = canvas.getByRole('textbox', { name: 'Edit Label' });
    await userEvent.clear(label);
    await userEvent.type(label, 'North Star Records{Enter}');
    await expect(
      await canvas.findByText('Could not save release metadata')
    ).toBeVisible();
  },
};
