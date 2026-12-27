import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { createRef } from 'react';
import {
  DesktopAuthPhoneStep,
  DesktopAuthPhoneStepActions,
} from './DesktopAuthPhoneStep';
import {
  DesktopAuthCancelButton,
  DesktopAuthStatus,
} from './DesktopAuthSharedView';

// A synthetic matrix stands in for a real sign-in link: stories never encode
// an auth URL.
const SYNTHETIC_QR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" width="192" height="192"><path fill="#fff" d="M0 0h29v29H0z"/><path d="M4 4h7v7H4zM18 4h7v7h-7zM4 18h7v7H4zM13 13h3v3h-3z"/></svg>';
const COPY =
  'Scan with your phone, finish signing in there, then enter the return code here.';

function PhoneStep({
  copy = COPY,
  qrError = null,
  qrSvg = SYNTHETIC_QR_SVG,
  status = 'Finish signing in on your phone, then enter the code it shows.',
}: Readonly<{
  copy?: string;
  qrError?: string | null;
  qrSvg?: string | null;
  status?: string;
}>) {
  return (
    <div className='flex w-screen justify-center px-6 py-6'>
      <DesktopAuthPhoneStep
        qrError={qrError}
        qrSvg={qrSvg}
        sectionRef={createRef()}
        status={<DesktopAuthStatus id='phone-step-status' text={status} />}
        supportingCopy={copy}
      >
        <DesktopAuthPhoneStepActions
          cancelButton={<DesktopAuthCancelButton onCancel={() => undefined} />}
          onBack={() => undefined}
        />
      </DesktopAuthPhoneStep>
    </div>
  );
}

/**
 * The Mac handoff phone step: the QR sits beside its instructions so the
 * short 840x350 window shows every control without scrolling.
 */
const meta = {
  title: 'Auth/Desktop/DesktopAuthPhoneStep',
  component: PhoneStep,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof PhoneStep>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

/** Loading: the tile holds its size while the QR is created. */
export const Loading: Story = {
  args: { qrSvg: null, status: 'Creating the QR code...' },
};

/** Error: no QR, so the actions stand alone. */
export const ErrorQrFailed: Story = {
  args: {
    qrError: 'The QR code could not be created. Choose another sign-in option.',
    qrSvg: null,
    status: 'The QR code could not be created. Choose another sign-in option.',
  },
};

/** Offline: the redeem could not reach Jovie, the QR stays. */
export const Offline: Story = {
  args: {
    status: 'Could not reach Jovie. Check your connection and try again.',
  },
};

/** Long content: wrapped copy beside the QR. */
export const LongContent: Story = {
  args: {
    copy: `${COPY} Any phone or browser can finish it, and the code works once.`,
  },
};

/** Right-to-left: the columns mirror. */
export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: { copy: 'امسح الرمز بهاتفك، ثم أدخل رمز العودة هنا.' },
};
