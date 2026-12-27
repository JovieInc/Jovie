import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { DesktopQrOverlay } from './DesktopQrOverlay';

const longHandle =
  'verylongartistnamewithmanycharactersforoverflowandqrurlencodingchecks';
const rtlHandle = 'فنان-طويل-الاسم';

const meta = {
  title: 'Profile/DesktopQrOverlay',
  component: DesktopQrOverlay,
  args: {
    handle: 'testartist',
  },
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta<typeof DesktopQrOverlay>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {};

export const LongContentHandle: Story = {
  args: {
    handle: longHandle,
  },
};

export const RtlOverflowHandle: Story = {
  args: {
    handle: rtlHandle,
  },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

export const LoadingBeforeWindowLoad: Story = {
  beforeEach: () => {
    Object.defineProperty(document, 'readyState', {
      configurable: true,
      value: 'loading',
    });
    return () => {
      Reflect.deleteProperty(document, 'readyState');
    };
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Open On Phone' })
    );
    await expect(canvas.getByTestId('desktop-qr-placeholder')).toHaveClass(
      'skeleton'
    );
  },
};

// Local QR generation needs no connection. An unreadable image uses the fallback.
export const OfflineQrUnavailable: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Open On Phone' })
    );
    const image = await canvas.findByRole('img', {
      name: 'Scan To Open This Profile On Your Phone',
    });
    image.dispatchEvent(new Event('error'));
    await expect(await canvas.findByText('QR code unavailable')).toBeVisible();
  },
};
