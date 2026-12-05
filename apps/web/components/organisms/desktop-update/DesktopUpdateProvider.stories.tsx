import { Button, Input } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { JovieDesktopUpdatesBridge } from '@/lib/desktop/desktop-updates';
import {
  DesktopUpdateProvider,
  useDesktopUpdateContext,
} from './DesktopUpdateProvider';

/**
 * JOV-12023: a browser Storybook canvas has no desktop update bridge, so the
 * Web shells render only their children. With a bridge, passive updates stay
 * quiet; details open on request. The modal stays a deferred import (see its
 * stories for every update state).
 */
const meta = {
  title: 'Organisms/DesktopUpdateProvider',
  component: DesktopUpdateProvider,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof DesktopUpdateProvider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WebShell: Story = {
  args: {
    children: (
      <div className='p-4 text-app text-primary-token'>Shell content</div>
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Shell content')
    ).toBeVisible();
    await expect(
      within(canvasElement.ownerDocument.body).queryByRole('dialog')
    ).toBeNull();
  },
};

function WorkingShell() {
  const update = useDesktopUpdateContext();
  return (
    <main className='flex w-80 flex-col gap-3 text-app text-primary-token'>
      <label htmlFor='update-story-draft'>Message</label>
      <Input id='update-story-draft' placeholder='Keep writing…' />
      <Button variant='ghost' onClick={() => update?.openModal()}>
        Update Available
      </Button>
    </main>
  );
}

export const AvailableWhileWorking: Story = {
  beforeEach: () => {
    const previous = Object.getOwnPropertyDescriptor(window, 'jovieDesktop');
    const updates: JovieDesktopUpdatesBridge = {
      getState: async () => ({
        state: 'available',
        version: '26.11.6',
        releaseDate: null,
        notesUrl: '/changelog',
      }),
      check: async () => ({ ok: true }),
      download: async () => ({ ok: true }),
      install: async () => ({ ok: true }),
      onState: () => () => undefined,
    };
    Object.defineProperty(window, 'jovieDesktop', {
      configurable: true,
      value: { updates },
    });
    return () => {
      if (previous) Object.defineProperty(window, 'jovieDesktop', previous);
      else Reflect.deleteProperty(window, 'jovieDesktop');
    };
  },
  args: { children: <WorkingShell /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const draft = canvas.getByRole('textbox', { name: 'Message' });
    await userEvent.type(draft, 'A message in progress');
    await expect(draft).toHaveFocus();
    await expect(body.queryByRole('dialog')).toBeNull();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Update Available' })
    );
    await expect(await body.findByRole('dialog')).toBeVisible();
    await userEvent.click(body.getByRole('button', { name: 'Later' }));
    await expect(draft).toHaveValue('A message in progress');
  },
};
