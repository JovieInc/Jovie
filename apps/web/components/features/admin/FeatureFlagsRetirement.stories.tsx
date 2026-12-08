import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { APP_ROUTES } from '@/constants/routes';
import { FeatureFlagsRetirement } from './FeatureFlagsRetirement';

const meta = {
  title: 'Admin/Feature Flags Retirement',
  component: FeatureFlagsRetirement,
  parameters: {
    layout: 'padded',
    nextjs: { navigation: { pathname: APP_ROUTES.ADMIN_FEATURES } },
  },
} satisfies Meta<typeof FeatureFlagsRetirement>;

export default meta;

export const Retired: StoryObj<typeof meta> = {};
