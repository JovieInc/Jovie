import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect } from 'react';
import { shippingRegistryStoryView as body } from '@/app/app/(shell)/admin/shipping/fixtures/registry-story-view';
import { ShippingRegistry } from '@/app/app/(shell)/admin/shipping/ShippingRegistry';

const meta = {
  title: 'Admin/Shipping/ShippingRegistry',
  component: ShippingRegistry,
  parameters: { layout: 'padded' },
  decorators: [
    Story => {
      useEffect(() => {
        const original = globalThis.fetch;
        globalThis.fetch = (input, init) =>
          String(input).includes('shipping-registry')
            ? Promise.resolve(
                new Response(JSON.stringify(body), {
                  headers: { 'content-type': 'application/json' },
                })
              )
            : original(input, init);
        return () => {
          globalThis.fetch = original;
        };
      }, []);
      return <Story />;
    },
  ],
} satisfies Meta<typeof ShippingRegistry>;
export default meta;
export const Populated: StoryObj<typeof meta> = {};
