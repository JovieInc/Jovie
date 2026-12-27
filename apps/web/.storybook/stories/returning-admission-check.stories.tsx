import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import { WaitlistSuccessView } from '@/components/features/waitlist/WaitlistSuccessView';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { createSignedInApiMock } from '../signed-in-session';

type ApiMockWindow = Window & {
  __jovieApiMock?: ReturnType<typeof createSignedInApiMock>;
};

const claimRequested = fn();

/** The receipt a held artist reopens while the new decision is requested. */
const meta = {
  title: 'Marketing/Routes/Waitlist/ReturningAdmissionCheck',
  component: WaitlistSuccessView,
  args: { reservedHandle: 'miravale', recheckAdmission: true },
  parameters: {
    layout: 'fullscreen',
    backgrounds: { default: 'dark' },
    themes: { themeOverride: 'dark' },
  },
  beforeEach: () => {
    claimRequested.mockClear();
    const apiMockWindow = window as ApiMockWindow;
    const previous = apiMockWindow.__jovieApiMock;
    const signedIn = createSignedInApiMock();
    apiMockWindow.__jovieApiMock = request => {
      if (request.url.pathname === '/api/onboarding/claim') {
        claimRequested();
        return Response.json({ claimed: 0 });
      }
      return signedIn(request);
    };
    return () => {
      apiMockWindow.__jovieApiMock = previous;
    };
  },
  render: args => (
    <JovieAuthValuesProvider>
      <WaitlistSuccessView {...args} />
    </JovieAuthValuesProvider>
  ),
} satisfies Meta<typeof WaitlistSuccessView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StillHeld: Story = {
  name: 'Returning artist / still held',
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(claimRequested).toHaveBeenCalledOnce());
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Your address is saved' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Check Again' })
    ).toBeVisible();
    await expect(canvas.queryByText(/paused|straight in/i)).toBeNull();
  },
};

export const StillHeldMobile: Story = {
  ...StillHeld,
  name: 'Returning artist / still held / mobile',
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};
