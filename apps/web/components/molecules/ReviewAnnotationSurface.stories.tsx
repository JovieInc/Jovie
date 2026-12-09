import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen, userEvent } from 'storybook/test';
import {
  type ReviewAnnotationPhase,
  type ReviewAnnotationPoint,
  ReviewAnnotationSurface,
} from './ReviewAnnotationSurface';

/**
 * The shared review annotation surface: one full-bleed image frame that owns
 * pointer-to-normalized mapping, the focus ring, the keyboard cursor and
 * activation. Callers draw or place pins from the callbacks.
 */
const meta = {
  title: 'Molecules/ReviewAnnotationSurface',
  component: ReviewAnnotationSurface,
  parameters: { layout: 'padded' },
  args: {
    ariaLabel: 'Annotate capture',
    aspectRatio: '1280 / 720',
    testId: 'annotation-surface',
    tool: 'pin',
    children: (
      <div className='grid size-full place-items-center bg-surface-1 text-xs text-secondary-token'>
        Capture
      </div>
    ),
  },
  decorators: [
    Story => (
      <div className='w-96'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ReviewAnnotationSurface>;

/** Collects the normalized reports the surface emits through `onPointer`. */
const reported: {
  phase: ReviewAnnotationPhase;
  point: ReviewAnnotationPoint;
}[] = [];

export default meta;
type Story = StoryObj<typeof meta>;

/** Pin tool: a pin cell cursor, Enter acts at the keyboard cursor. */
export const PinTool: Story = {};

/** Draw tool: a crosshair, arrows extend the stroke. */
export const DrawTool: Story = { args: { tool: 'draw' } };

/** Disabled: read-only surface stays out of the tab order. */
export const Disabled: Story = { args: { disabled: true } };

/** Long content: a tall image keeps its frame and never clips the cursor. */
export const LongContent: Story = {
  args: {
    aspectRatio: '390 / 844',
    ariaLabel: 'Annotate a very tall phone capture of the profile page',
  },
  play: async () => {
    await expect(screen.getByTestId('annotation-surface')).toHaveStyle({
      aspectRatio: '390 / 844',
    });
  },
};

/** RTL overflow: Arabic chrome keeps the surface bounds intact. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: { ariaLabel: 'علّق على اللقطة' },
  play: async () => {
    await expect(screen.getByTestId('annotation-surface')).toBeInTheDocument();
  },
};

/** Keyboard: arrows move the cursor and Enter activates at it. */
export const KeyboardPlacement: Story = {
  play: async () => {
    const node = screen.getByTestId('annotation-surface');
    node.focus();
    await userEvent.keyboard('{ArrowRight}{ArrowDown}{Enter}');
    await expect(node).toHaveAttribute('data-focused', 'true');
  },
};

/** Pointer: every pen phase arrives with its normalized point. */
export const PointerPhases: Story = {
  args: {
    onPointer: (phase, point) => {
      reported.push({ phase, point });
    },
    onCursorMove: point => {
      reported.push({ phase: 'move', point });
    },
  },
};

/** Partial: the capture is still arriving, so the frame holds its geometry. */
export const PartialLoadingCapture: Story = {
  args: {
    children: (
      <div className='grid size-full place-items-center bg-surface-0 text-xs text-tertiary-token'>
        Loading capture…
      </div>
    ),
  },
  play: async () => {
    await expect(screen.getByText('Loading capture…')).toBeVisible();
  },
};

/** Permission denied: a reviewer without annotation rights gets a read-only frame. */
export const PermissionDeniedReadOnly: Story = {
  args: {
    disabled: true,
    ariaLabel: 'Capture is read-only for your role',
    children: (
      <div className='grid size-full place-items-center bg-surface-0 text-xs text-secondary-token'>
        Read only
      </div>
    ),
  },
  play: async () => {
    await expect(screen.getByTestId('annotation-surface')).toBeDisabled();
  },
};
