import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LibrarySharePassphraseGate } from './LibrarySharePassphraseGate';

const meta = {
  title: 'Features/LibraryShare/LibrarySharePassphraseGate/States',
  component: LibrarySharePassphraseGate,
  parameters: { layout: 'centered' },
  args: {
    title: 'Private drop',
    artistName: 'Avery Stone',
    onUnlock: (async () => true) as (passphrase: string) => Promise<boolean>,
  },
} satisfies Meta<typeof LibrarySharePassphraseGate>;

export default meta;
type Story = StoryObj<typeof meta>;

const attempt = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement);
  await userEvent.type(canvas.getByLabelText('Passphrase'), 'summer-lights');
  await userEvent.click(canvas.getByRole('button', { name: 'Unlock drop' }));
};

/** Loading: the unlock request is still in flight. */
export const LoadingUnlock: Story = {
  args: { onUnlock: () => new Promise<boolean>(() => {}) },
  play: async ({ canvasElement }) => {
    await attempt(canvasElement);
    await expect(
      within(canvasElement).getByRole('button', { name: 'Unlocking…' })
    ).toBeDisabled();
  },
};

/** Empty: no passphrase typed, so the unlock action stays disabled. */
export const EmptyPassphrase: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Unlock drop' })
    ).toBeDisabled();
  },
};

/** Error: the unlock request failed for a reason other than the passphrase. */
export const ErrorUnlockFailed: Story = {
  args: {
    onUnlock: async () => {
      throw new Error('unexpected');
    },
  },
  play: async ({ canvasElement }) => {
    await attempt(canvasElement);
    await expect(
      await within(canvasElement).findByRole('alert')
    ).toHaveTextContent('We could not unlock this drop.');
  },
};

/** Long content: a long drop title and artist name wrap under the lock. */
export const LongContentTitle: Story = {
  args: {
    title:
      'The extraordinary private drop shared after the anniversary listening party',
    artistName:
      'The Extraordinarily Long Named Collective of the Northern Lights',
  },
};

/** Offline: the unlock request never reaches the network. */
export const OfflineUnlock: Story = {
  args: {
    onUnlock: () => Promise.reject(new TypeError('Failed to fetch')),
  },
  play: async ({ canvasElement }) => {
    await attempt(canvasElement);
    await expect(
      await within(canvasElement).findByRole('alert')
    ).toHaveTextContent('We could not unlock this drop.');
  },
};

/** Permission denied: the passphrase is wrong, so the drop stays locked. */
export const PermissionDeniedWrongPassphrase: Story = {
  args: { onUnlock: async () => false },
  play: async ({ canvasElement }) => {
    await attempt(canvasElement);
    await expect(
      await within(canvasElement).findByRole('alert')
    ).toHaveTextContent('Incorrect passphrase. Try again.');
    await expect(
      within(canvasElement).getByRole('button', { name: 'Unlock drop' })
    ).toBeEnabled();
  },
};

/** Rtl: the gate mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: { title: 'إصدار خاص', artistName: 'أفري ستون' },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};
