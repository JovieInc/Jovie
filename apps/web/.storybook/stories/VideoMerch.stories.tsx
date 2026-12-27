import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { YouTubeMerchRelationshipEditor } from '@/app/app/(shell)/library/YouTubeAssetDrawerPanels';

const meta = {
  title: 'App/Library/Video Merch',
  component: YouTubeMerchRelationshipEditor,
  parameters: { layout: 'fullscreen' },
  args: {
    profileId: null,
    videoId: 'demo-video',
    disabled: false,
    relationships: [],
    merchProducts: [
      'Tour hoodie',
      'Moon cap',
      'Iris poster',
      'Blue tee',
      'Canvas tote',
      'Enamel pin',
      'Embroidered patch',
      'Sticker pack',
      'Studio mug',
      'Sky print',
    ].map((title, index) => ({ id: `merch-${index}`, title })),
  },
  render: args => (
    <aside
      aria-label='Video inspector'
      className='ml-auto min-h-screen w-full max-w-sm bg-surface-1 p-4'
    >
      <h2 className='mb-3 text-sm text-primary-token'>Related Work</h2>
      <YouTubeMerchRelationshipEditor {...args} />
    </aside>
  ),
} satisfies Meta<typeof YouTubeMerchRelationshipEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OpenCatalog: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Tag' })).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Choose merch' }));
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByPlaceholderText('Search...')).toBeVisible();
    await expect(
      page.getByRole('menuitemradio', { name: 'Tour hoodie' })
    ).toBeVisible();
  },
};
