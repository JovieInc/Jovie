import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { CatalogPicker } from './CatalogPicker';

const options = [
  'Glass Harbor',
  'Wild Iris',
  'Mosaic',
  'Blue Fold',
  'Late Bus',
  'Moon Index',
  'Fennel',
  'Thread',
  'Telegraph',
  'Hollow',
].map(title => ({ value: title, label: title }));

const meta = {
  title: 'Library/CatalogPicker',
  component: CatalogPicker,
  args: {
    label: 'Release',
    placeholder: 'No release',
    value: 'Glass Harbor',
    options,
    onValueChange: () => undefined,
  },
} satisfies Meta<typeof CatalogPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Searchable: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Release, Glass Harbor' })
    );
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByPlaceholderText('Search...')).toBeVisible();
    await expect(
      page.getByRole('menuitemradio', { name: 'Glass Harbor' })
    ).toHaveAttribute('aria-checked', 'true');
  },
};

export const ShortList: Story = { args: { options: options.slice(0, 3) } };
export const Saving: Story = { args: { disabled: true } };
