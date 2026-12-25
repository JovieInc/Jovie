import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import { ReturningAdmissionCheck } from '@/app/waitlist/ReturningAdmissionCheck';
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
  component: ReturningAdmissionCheck,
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
  render: () => (
    <JovieAuthValuesProvider>
      <ReturningAdmissionCheck />
      <WaitlistSuccessView email='artist@example.com' />
    </JovieAuthValuesProvider>
  ),
} satisfies Meta<typeof ReturningAdmissionCheck>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StillHeld: Story = {
  name: 'Returning artist / still held',
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(claimRequested).toHaveBeenCalledOnce());
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: "You're on the waitlist." })
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'Review Your Request' })
    ).toBeVisible();
  },
};

export const StillHeldMobile: Story = {
  ...StillHeld,
  name: 'Returning artist / still held / mobile',
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};
