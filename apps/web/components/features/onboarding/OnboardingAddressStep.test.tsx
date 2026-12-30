import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  ADDRESS_STEP_SLOW_AFTER_MS,
  OnboardingAddressStep,
  type OnboardingAddressStepProps,
} from './OnboardingAddressStep';
import { readTypedHandle } from './onboardingAddressStepTurn';

type Answer = {
  readonly data?: {
    readonly available: boolean;
    readonly error?: string;
    readonly suggestedAlternatives?: readonly string[];
  };
  readonly isError?: boolean;
  readonly isFetching?: boolean;
};

const check = vi.hoisted(() => ({
  answers: {} as Record<string, unknown>,
  refetch: vi.fn(),
}));

vi.mock('@tanstack/react-pacer', () => ({
  useDebouncedValue: (value: unknown) => [value],
}));
vi.mock('@/lib/queries/useHandleAvailabilityQuery', () => ({
  useHandleAvailabilityQuery: ({ handle }: { handle: string }) => ({
    data: undefined,
    isError: false,
    isFetching: false,
    refetch: check.refetch,
    ...((check.answers[handle] as Answer | undefined) ?? {
      data: { available: true },
    }),
  }),
}));

function Step(props: Partial<OnboardingAddressStepProps>) {
  const [handle, setHandle] = useState(props.handle ?? 'ivo');
  return (
    <OnboardingAddressStep
      onConfirm={vi.fn()}
      {...props}
      handle={handle}
      onHandleChange={setHandle}
    />
  );
}
const field = () => screen.getByRole('textbox', { name: 'Your Address' });
const next = () => screen.getByRole('button', { name: 'Continue' });
const status = () => screen.getByRole('status');

describe('OnboardingAddressStep', () => {
  beforeEach(() => {
    check.answers = {};
    check.refetch.mockReset();
  });

  it('opens on the suggested address, ready to type or continue', async () => {
    const onConfirm = vi.fn();
    const { container } = render(<Step onConfirm={onConfirm} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Pick your address' })
    ).toBeInTheDocument();
    expect(field()).toHaveFocus();
    expect(field()).toHaveValue('ivo');
    expect(status()).toHaveTextContent('It’s yours if you want it');
    await expectNoA11yViolations(container);

    await userEvent.keyboard('{Enter}');
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('ivo');
  });

  it('says a taken address is taken and offers two free ones', async () => {
    const analytics = await import('@/lib/analytics/signup-funnel-client');
    const setup = vi.spyOn(analytics, 'trackSetupOnce');
    check.answers.mira = {
      data: {
        available: false,
        suggestedAlternatives: ['mira1', 'mira2', 'mira3'],
      },
    } satisfies Answer;
    const onConfirm = vi.fn();
    const { container } = render(<Step handle='mira' onConfirm={onConfirm} />);
    expect(status()).toHaveTextContent('Somebody has that one. These are free');
    expect(field()).toBeInvalid();
    expect(setup).not.toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'address_taken' })
    );
    expect(screen.getAllByTestId('onboarding-address-offer')).toHaveLength(2);
    await expectNoA11yViolations(container);
    await userEvent.keyboard('{Enter}');
    await userEvent.click(next());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(setup).toHaveBeenCalledWith({
      step: 'address_shown',
      reason: 'address_taken',
    });
    setup.mockRestore();
    expect(field()).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'mira2' }));
    expect(field()).toHaveValue('mira2');
    expect(field()).toHaveFocus();
    await userEvent.click(next());
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('mira2');
  });

  it('never offers an address the server has not checked', () => {
    check.answers.mira = { data: { available: false } } satisfies Answer;
    render(<Step handle='mira' />);
    expect(status()).toHaveTextContent('Somebody has that one');
    expect(screen.queryByTestId('onboarding-address-offer')).toBeNull();
  });

  it.each([
    ['', 'Type the name you want'],
    ['iv', 'At least 3 characters'],
    ['1ivo', 'Start with a letter'],
    ['ivo-', 'End with a letter or a number'],
    ['i--vo', 'One hyphen at a time'],
    ['i'.repeat(31), 'No more than 30 characters'],
    ['ívo', 'Only letters, numbers, dots, hyphens and underscores'],
    ['support', 'We’re keeping that one. Try another'],
  ])('explains %j and never sends it', async (handle, words) => {
    check.answers[handle] = { data: { available: false } } satisfies Answer;
    const onConfirm = vi.fn();
    render(<Step handle={handle} onConfirm={onConfirm} />);
    expect(status()).toHaveTextContent(words);
    await userEvent.click(next());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.each([
    { data: { available: false, error: 'Too many requests. Please wait.' } },
    { isError: true },
  ] satisfies Answer[])(
    'promises nothing when the check fails: %j',
    async answer => {
      check.answers.ivo = answer;
      const onConfirm = vi.fn();
      render(<Step onConfirm={onConfirm} />);
      expect(status()).toHaveTextContent('We couldn’t check that one');
      await userEvent.click(next());
      expect(onConfirm).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      expect(field()).toHaveValue('ivo');
      expect(check.refetch).toHaveBeenCalledOnce();
    }
  );

  it.each([
    [true, 1],
    [false, 0],
  ])('holds Continue until the check answers: free %s', async (free, sent) => {
    check.answers.ivo = { isFetching: true } satisfies Answer;
    const onConfirm = vi.fn();
    const view = render(<Step onConfirm={onConfirm} />);
    await userEvent.click(next());
    expect(onConfirm).not.toHaveBeenCalled();

    check.answers.ivo = { data: { available: free } } satisfies Answer;
    view.rerender(<Step onConfirm={onConfirm} />);
    expect(onConfirm).toHaveBeenCalledTimes(sent);
  });

  it('forgets a held Continue when the address changes', async () => {
    check.answers.ivo = { isFetching: true } satisfies Answer;
    const onConfirm = vi.fn();
    render(<Step onConfirm={onConfirm} />);
    await userEvent.click(next());
    await userEvent.type(field(), 'l');
    expect(status()).toHaveTextContent('It’s yours if you want it');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('says a slow check is still running', () => {
    vi.useFakeTimers();
    try {
      check.answers.ivo = { isFetching: true } satisfies Answer;
      render(<Step />);
      expect(status()).toHaveTextContent('Checking');
      act(() => vi.advanceTimersByTime(ADDRESS_STEP_SLOW_AFTER_MS));
      expect(status()).toHaveTextContent('Still checking');
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds the address while a first suggestion or a save is on its way', () => {
    const view = render(<Step loading />);
    expect(status()).toHaveTextContent('Finding you an address');
    expect(field()).toHaveValue('');
    expect(next()).toBeDisabled();

    view.rerender(<Step saving disabled />);
    expect(status()).toHaveTextContent('Saving it for you');
    expect(field()).toHaveValue('ivo');
    expect(field()).toHaveAttribute('readonly');
    expect(next()).toBeDisabled();
  });

  it('shows a failed send with its own retry', () => {
    render(<Step recovery={<p role='alert'>Try that again</p>} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Try that again');
  });
});

describe('readTypedHandle', () => {
  it.each([
    ['Ivo Lindqvist', 'ivolindqvist'],
    ['@ivo', 'ivo'],
    ['jov.ie/ivo', 'ivo'],
    ['https://www.jov.ie/Ivo?ref=x', 'ivo'],
    [' ivo ', 'ivo'],
  ])('reads %j as %s', (typed, handle) => {
    expect(readTypedHandle(typed)).toBe(handle);
  });
});
