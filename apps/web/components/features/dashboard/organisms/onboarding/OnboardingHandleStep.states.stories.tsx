import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { OnboardingHandleStep } from './OnboardingHandleStep';

const available = {
  available: true,
  checking: false,
  error: null,
  clientValid: true,
  suggestions: [] as string[],
};

const withFrame: Decorator = function HandleFrameDecorator(Story) {
  return (
    <div className='w-full max-w-2xl bg-page p-8 text-primary-token'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Features/Dashboard/Organisms/Onboarding/OnboardingHandleStep/States',
  component: OnboardingHandleStep,
  parameters: { layout: 'centered' },
  args: {
    title: 'Claim your handle',
    prompt: 'Pick the address fans will remember.',
    handleInput: 'artisthandle',
    isHydrated: true,
    handleValidation: available,
    stateError: null,
    isSubmitting: false,
    isTransitioning: false,
    ctaDisabledReason: null,
    inputRef: { current: null },
    onHandleChange: () => {},
    onSubmit: () => {},
  },
  decorators: [withFrame],
} satisfies Meta<typeof OnboardingHandleStep>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: validation is in flight while the step stays editable. */
export const LoadingValidation: Story = {
  args: {
    handleValidation: { ...available, available: false, checking: true },
  },
};

/** Empty: no handle typed yet, so the claim action is disabled. */
export const EmptyHandle: Story = {
  args: {
    handleInput: '',
    ctaDisabledReason: 'Enter a handle to continue.',
    handleValidation: { ...available, available: false, clientValid: false },
  },
};

/** Error: the handle is already taken. */
export const ErrorHandleUnavailable: Story = {
  args: {
    handleValidation: {
      ...available,
      available: false,
      error: 'That handle is taken.',
    },
  },
};

/** Partial: a suggested handle is offered next to the rejected one. */
export const PartialSuggestionsOffered: Story = {
  args: {
    handleValidation: {
      ...available,
      available: false,
      suggestions: ['artisthandlemusic', 'artisthandle', 'artist-handle'],
    },
  },
};

/** Long content: a long display title and handle wrap without clipping. */
export const LongContentTitle: Story = {
  args: {
    title:
      'Claim the handle that will introduce your music to every new listener',
    handleInput:
      'the-extraordinarily-long-artist-handle-of-the-northern-lights',
  },
};

/** Offline: handle validation could not reach the server. */
export const OfflineValidationUnavailable: Story = {
  args: {
    stateError: 'We could not check that handle. Check your connection.',
    handleValidation: { ...available, available: false, checking: false },
  },
};

/** Rtl: the claim pill mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: { title: 'احجز اسمك', handleInput: 'نجمة' },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};
