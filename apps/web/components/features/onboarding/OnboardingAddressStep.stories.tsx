import '../../../styles/system-b-app.css';
import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
  OnboardingAddressStep,
  type OnboardingAddressStepProps,
} from './OnboardingAddressStep';
import { OnboardingStepFrame } from './OnboardingStepFrame';

type ApiMock = (request: {
  url: URL;
}) => Response | Promise<Response> | undefined;

const TAKEN = new Set(['mira', 'ivolindqvist']);

/** Answers like /api/handle/check, without a network. */
const answer = (url: URL) => {
  const handle = url.searchParams.get('handle') ?? '';
  return Response.json(
    TAKEN.has(handle)
      ? {
          available: false,
          handle,
          reason: 'taken',
          suggestedAlternatives: [`${handle}1`, `${handle}2`, `${handle}3`],
        }
      : { available: true, handle, reason: 'available' }
  );
};

function mockHandleApi(respond: (url: URL) => Response | Promise<Response>) {
  return () => {
    const host = window as Window & { __jovieApiMock?: ApiMock };
    const previous = host.__jovieApiMock;
    host.__jovieApiMock = ({ url }) =>
      url.pathname === '/api/handle/check' ? respond(url) : undefined;
    return () => {
      host.__jovieApiMock = previous;
    };
  };
}

function TypingStep(props: OnboardingAddressStepProps) {
  const [handle, setHandle] = useState(props.handle);
  return (
    <OnboardingAddressStep
      {...props}
      handle={handle}
      onHandleChange={setHandle}
    />
  );
}

const meta = {
  title: 'Features/Onboarding/OnboardingAddressStep',
  component: OnboardingAddressStep,
  parameters: {
    layout: 'fullscreen',
    chromatic: { viewports: [390, 1440] },
  },
  args: {
    handle: 'ivo',
    onHandleChange: () => {},
    onConfirm: () => {},
  },
  beforeEach: mockHandleApi(answer),
  render: args => <TypingStep {...args} />,
  decorators: [
    Story => (
      <OnboardingStepFrame
        leading={
          <Button variant='ghost' size='sm' className='-ml-2.5 mt-2 shrink-0'>
            Back
          </Button>
        }
      >
        <Story />
      </OnboardingStepFrame>
    ),
  ],
} satisfies Meta<typeof OnboardingAddressStep>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Pick your address' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('textbox', { name: 'Your Address' })
    ).toHaveFocus();
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled()
    );
  },
};

/** The server is still working out a first suggestion. */
export const Loading: Story = { args: { handle: '', loading: true } };

export const LoadingCheck: Story = {
  args: { handle: 'ivocheck' },
  beforeEach: mockHandleApi(() => new Promise<Response>(() => {})),
};

export const LoadingSave: Story = {
  args: { handle: 'ivosave', saving: true, disabled: true },
};

export const Disabled: Story = {
  args: { handle: 'ivowait', disabled: true },
};

export const Empty: Story = { args: { handle: '' } };

/** Somebody has it: two free ones, and one tap takes either. */
export const ErrorTaken: Story = {
  args: { handle: 'mira' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getAllByTestId('onboarding-address-offer')).toHaveLength(2)
    );
    await expect(
      canvas.getByRole('button', { name: 'Continue' })
    ).toBeDisabled();
  },
};

export const OfferTaken: Story = {
  args: { handle: 'ivolindqvist' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'ivolindqvist2' })
    );
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled()
    );
  },
};

export const ErrorReserved: Story = { args: { handle: 'support' } };

export const PartialTooShort: Story = { args: { handle: 'iv' } };

/** The check did not answer, so nothing is promised. */
export const OfflineCheck: Story = {
  args: { handle: 'ivooffline' },
  beforeEach: mockHandleApi(() =>
    Response.json({ error: 'Service temporarily unavailable' }, { status: 503 })
  ),
};

export const LongContent: Story = {
  args: { handle: 'theextraordinarilylongnamedorc' },
};

export const ErrorTooLong: Story = {
  args: { handle: 'theextraordinarilylongnamedorchestra' },
};

export const Rtl: Story = {
  args: { handle: 'fairuz' },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
