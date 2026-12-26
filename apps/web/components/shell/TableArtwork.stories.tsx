import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { TableArtwork } from './TableArtwork';

const cover =
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="coral"/><circle cx="40" cy="40" r="25" fill="dodgerblue"/></svg>';

const meta = {
  title: 'Shell/TableArtwork',
  component: TableArtwork,
  parameters: { layout: 'centered' },
  args: {
    size: 40,
    title: 'Blue Hour',
    src: `data:image/svg+xml,${encodeURIComponent(cover)}`,
  },
  render: args => (
    <table>
      <tbody>
        <tr>
          <td>
            <TableArtwork {...args} />
          </td>
          <td>
            <Button type='button' className='px-3'>
              {args.title}
            </Button>
          </td>
        </tr>
      </tbody>
    </table>
  ),
} satisfies Meta<typeof TableArtwork>;

export default meta;

export const Default: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    const layer = canvasElement.querySelector('canvas');
    if (!layer) throw new Error('Missing table artwork layer');
    await waitFor(() => expect(layer).toHaveAttribute('data-ready'));
    await userEvent.tab();
    await expect(button).toHaveFocus();
    const opacity = globalThis.matchMedia('(hover: hover)').matches
      ? '0'
      : '0.68';
    await waitFor(() => expect(getComputedStyle(layer).opacity).toBe(opacity));
  },
};
