import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ImageAnnotationSurface } from './image-annotation-surface';

const meta: Meta<typeof ImageAnnotationSurface> = {
  title: 'UI/Atoms/ImageAnnotationSurface',
  component: ImageAnnotationSurface,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: {
    ariaLabel: 'Annotate capture',
    aspectRatio: '1280 / 720',
    testId: 'annotation-surface',
    onPointerDown: fn(),
    onFocusChange: fn(),
    children: (
      <span className='grid size-full place-items-center bg-surface-1 text-xs text-secondary-token'>
        Capture
      </span>
    ),
  },
  decorators: [
    Story => (
      <div className='w-96 max-w-full'>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Default: one named button whose box is the 16:9 image box. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', {
      name: 'Annotate capture',
    });
    await expect(surface).toHaveAttribute(
      'data-slot',
      'image-annotation-surface'
    );
    await expect(surface).toHaveStyle({ aspectRatio: '1280 / 720' });
  },
};

/** Portrait: a tall phone capture keeps its own ratio. */
export const PortraitRatio: Story = {
  args: { aspectRatio: '390 / 844', ariaLabel: 'Annotate phone capture' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Annotate phone capture',
      })
    ).toHaveStyle({ aspectRatio: '390 / 844' });
  },
};

/** Keyboard: the frame is a tab stop and reports focus to its caller. */
export const KeyboardFocus: Story = {
  play: async ({ canvasElement, args }) => {
    const surface = within(canvasElement).getByRole('button', {
      name: 'Annotate capture',
    });
    surface.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(args.onFocusChange).toHaveBeenLastCalledWith(true);
  },
};

/** Partial: the capture is still arriving, so the frame holds its box. */
export const PartialLoadingCapture: Story = {
  args: {
    ariaLabel: 'Loading capture…',
    children: (
      <span className='grid size-full place-items-center bg-surface-0 text-xs text-tertiary-token'>
        Loading capture…
      </span>
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Loading capture…')
    ).toBeVisible();
  },
};

/** Long content: a tall capture keeps its frame and never clips. */
export const LongContent: Story = {
  args: {
    aspectRatio: '390 / 844',
    ariaLabel: 'Annotate a very tall phone capture of the profile page',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Annotate a very tall phone capture of the profile page',
      })
    ).toHaveStyle({ aspectRatio: '390 / 844' });
  },
};

/** Disabled: read-only frames leave the tab order. */
export const Disabled: Story = {
  args: { disabled: true, ariaLabel: 'Capture is read-only' },
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', {
      name: 'Capture is read-only',
    });
    await expect(surface).toBeDisabled();
  },
};

/** Frame chrome: the atom owns the border and surface, callers add nothing. */
export const FrameChrome: Story = {
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', {
      name: 'Annotate capture',
    });
    await expect(surface.className).toContain('border-subtle');
    await expect(surface.className).toContain('bg-surface-1');
  },
};

/** Permission denied: a reviewer without annotation rights gets a read-only frame. */
export const PermissionDeniedReadOnly: Story = {
  args: {
    disabled: true,
    disabledReason: 'This capture is read-only for your role.',
    ariaLabel: 'Capture is read-only',
  },
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', {
      name: 'Capture is read-only',
    });
    await expect(surface).toBeDisabled();
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Capture is read-only',
        description: 'This capture is read-only for your role.',
      })
    ).toBeInTheDocument();
  },
};

/** RTL: Arabic chrome keeps the frame bounds. */
export const Rtl: Story = {
  args: { ariaLabel: 'علّق على اللقطة', children: <span>اللقطة</span> },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'علّق على اللقطة' })
    ).toBeVisible();
  },
};
