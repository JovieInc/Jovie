import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { DemoAudienceWorkspace } from './DemoAudienceWorkspace';

/**
 * State coverage for the /demo audience workspace. It reads fixed demo data;
 * loading variants reuse the production people-table components. Empty and error states belong
 * to DashboardAudienceWorkspace (see the waivers in
 * docs/design-system/component-certification.json).
 */
const meta = {
  title: 'Features/Demo/DemoAudienceWorkspace States',
  component: DemoAudienceWorkspace,
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta<typeof DemoAudienceWorkspace>;

export default meta;
type Story = StoryObj<typeof meta>;

// Explicit capture props also work in the Vitest browser runner, where
// per-story Next navigation query parameters do not reach useSearchParams.
export const LoadingAudience: Story = {
  args: { capture: 'loading' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('dashboard-audience-loading')
    ).toBeVisible();
  },
};

export const LoadingContactsQuery: Story = {
  args: { capture: 'contacts-loading' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('contacts-table')
    ).toBeVisible();
  },
};

export const LoadingContactsChunk: Story = {
  args: { capture: 'contacts-skeleton' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('contacts-table-loading')
    ).toBeVisible();
  },
};

/** Fixed demo data remains usable when the browser loses connectivity. */
export const OfflineAudience: Story = {
  args: { capture: 'crm' },
  beforeEach: () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    const wasOnline = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    return () => {
      if (original) Object.defineProperty(navigator, 'onLine', original);
      else Reflect.deleteProperty(navigator, 'onLine');
      globalThis.dispatchEvent(new Event(wasOnline ? 'online' : 'offline'));
    };
  },
  play: async ({ canvasElement }) => {
    globalThis.dispatchEvent(new Event('offline'));
    const audience = within(canvasElement).getByTestId(
      'demo-audience-capture-crm'
    );
    await expect(navigator.onLine).toBe(false);
    await expect(audience).toBeVisible();
    await expect(
      audience.querySelectorAll('tbody tr[data-index]').length
    ).toBeGreaterThan(0);
  },
};

/** Right-to-left: the demo audience inside an RTL document. */
export const RtlDocument: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
