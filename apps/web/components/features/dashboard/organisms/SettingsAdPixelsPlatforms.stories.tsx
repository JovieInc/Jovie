import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PlatformSection } from './SettingsAdPixelsPlatforms';

const meta = {
  title: 'Dashboard/Organisms/SettingsAdPixelsPlatforms',
  component: PlatformSection,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof PlatformSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const FacebookConfigured: Story = {
  args: {
    platform: 'Facebook Conversions API',
    platformKey: 'facebook',
    description: 'Track profile views and link clicks in Meta Ads Manager.',
    pixelIdLabel: 'Pixel ID',
    pixelIdPlaceholder: '1234567890123456',
    pixelIdName: 'facebookPixelId',
    pixelIdValue: '1234567890123456',
    tokenLabel: 'Access Token',
    tokenPlaceholder: 'EAAxxxxxxx...',
    tokenName: 'facebookAccessToken',
    tokenValue: '••••••••',
    helpUrl: 'https://www.facebook.com/business/help/952192354843755',
    helpText: 'Get credentials',
    isConfigured: true,
    health: {
      status: 'healthy',
      totalSent: 120,
      totalFailed: 0,
      lastSuccessAt: '2026-09-27T00:00:00.000Z',
    },
    onPixelIdChange: () => {},
    onTokenChange: () => {},
  },
};
