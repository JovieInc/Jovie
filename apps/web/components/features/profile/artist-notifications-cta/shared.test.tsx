import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import * as sharedModule from './shared';
import {
  profilePrimaryPillClassName,
  profileSecondaryPillClassName,
  SubscriptionDesktopErrorIndicator,
  SubscriptionFeedbackRail,
  SubscriptionFormSkeleton,
  SubscriptionOtpResendAction,
  SubscriptionPearlComposer,
  SubscriptionSuccess,
  subscriptionFeedbackCopyClassName,
} from './shared';

vi.mock('@/lib/queries/useNotificationStatusQuery', () => ({
  useUpdateSubscriberNameMutation: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
  }),
}));

vi.mock('@/lib/analytics', () => ({
  track: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

function expectCanonicalCtaGeometry(className: string) {
  expect(className).toMatch(/(?:^|\s)h-auto(?:\s|$)/);
  expect(className).toContain('min-h-7');
  expect(className).toContain('before:h-full');
  expect(className).toContain('before:min-h-11');
  expect(className).toContain('before:min-w-11');
  expect(className).toContain('before:w-full');
  expect(className).not.toMatch(/(?:^|\s)h-(?:7|11|12)(?:\s|$)/);
  expect(className).not.toContain('before:h-11');
}

describe('shared public-profile CTA primitives', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps primary semantic CTAs at 28px inside a 44px target', () => {
    expectCanonicalCtaGeometry(profilePrimaryPillClassName);
  });

  it('keeps secondary semantic CTAs at 28px inside a 44px target', () => {
    expectCanonicalCtaGeometry(profileSecondaryPillClassName);
  });

  it('renders the pearl composer around a canonical primary action', () => {
    render(
      <SubscriptionPearlComposer dataTestId='subscription-pearl-composer'>
        <span>First name</span>
      </SubscriptionPearlComposer>
    );

    expect(
      screen.getByTestId('subscription-pearl-composer')
    ).toBeInTheDocument();
    expect(screen.getByText('First name')).toBeInTheDocument();
  });

  it('renders the desktop error tooltip on the error token, not raw red-* (JOV-6773)', () => {
    render(<SubscriptionDesktopErrorIndicator error='Enter a valid email' />);

    const affordance = screen.getByRole('alert');
    expect(affordance.className).toContain('text-error');
    expect(affordance.className).not.toMatch(/\bred-\d/);

    const tooltip = screen.getByTestId('tooltip-content');
    expect(tooltip.className).toContain('text-error');
    expect(tooltip.className).not.toMatch(/\bred-\d/);
    expect(tooltip).toHaveTextContent('Enter a valid email');
  });

  it('no longer exports the dead raw-red subscriptionErrorTextClassName (JOV-6773)', () => {
    expect('subscriptionErrorTextClassName' in sharedModule).toBe(false);
  });

  it('renders the form skeleton as a full-rounded bar without an arbitrary radius override', () => {
    render(<SubscriptionFormSkeleton />);

    const skeleton = document.querySelector('[data-slot="skeleton"]');
    expect(skeleton).not.toBeNull();
    expect(skeleton?.className).toContain('rounded-full');
    expect(skeleton?.className).not.toMatch(/rounded-\[/);
  });

  it('uses PlainButton for OTP resend', async () => {
    const user = userEvent.setup();
    const onResend = vi.fn();
    render(
      <SubscriptionOtpResendAction
        resendCooldownEnd={0}
        isResending={false}
        onResend={onResend}
      />
    );

    const resend = screen.getByRole('button', { name: 'Resend code' });
    expect(resend).toHaveAttribute('data-slot', 'plain-button');
    await user.click(resend);
    expect(onResend).toHaveBeenCalledTimes(1);
  });
});

describe('subscription feedback a11y floors (WCAG 2.2 AA)', () => {
  it('renders feedback copy at the 4.5:1 composite floor, not the retired /68 blend', () => {
    // text-secondary-token/68 composited to ~#6f737a (4.02:1) on the dark
    // storybook canvas at 12px. /80 clears 5:1 with margin.
    expect(subscriptionFeedbackCopyClassName).toContain(
      'text-secondary-token/80'
    );
    expect(subscriptionFeedbackCopyClassName).not.toContain(
      'text-secondary-token/68'
    );

    render(
      <SubscriptionFeedbackRail message='We sent a code to artist@example.com' />
    );
    expect(
      screen.getByText('We sent a code to artist@example.com')
    ).toHaveClass('text-secondary-token/80');
  });
});

describe('shared cert floors', () => {
  it('has no axe violations across loading, error, and RTL frames', async () => {
    const { container, rerender } = render(
      <div className='w-80'>
        <SubscriptionFormSkeleton />
      </div>
    );
    await expectNoA11yViolations(container);

    rerender(
      <div className='flex h-16 items-center'>
        <SubscriptionDesktopErrorIndicator error='Enter a valid email' />
      </div>
    );
    await expectNoA11yViolations(container);

    rerender(
      <div dir='rtl' className='w-64'>
        <SubscriptionFeedbackRail message='Code sent to fan@example.com' />
      </div>
    );
    await expectNoA11yViolations(container);
  });

  it('retains typed name through parent rerender before save', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <SubscriptionSuccess
        artistName='Ada'
        handle='ada'
        artistId='artist-1'
        subscriberEmail='fan@example.com'
        subscribedChannels={{ email: true, sms: false }}
      />
    );

    const input = await screen.findByRole('textbox', { name: 'First Name' });
    // The pearl pill is a CompositeField, so its focus ring wraps input and Save.
    const pill = input.closest('[data-component="composite-field"]');
    expect(pill).not.toBeNull();
    expect(pill).toContainElement(screen.getByRole('button', { name: 'Save' }));
    await user.type(input, 'Kept');

    rerender(
      <SubscriptionSuccess
        artistName='Ada'
        handle='ada'
        artistId='artist-1'
        subscriberEmail='fan@example.com'
        subscribedChannels={{ email: true, sms: false }}
      />
    );

    expect(screen.getByRole('textbox', { name: 'First Name' })).toHaveValue(
      'Kept'
    );
  });
});
