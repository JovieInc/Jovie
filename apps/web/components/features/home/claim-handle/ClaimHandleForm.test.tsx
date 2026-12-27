import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const { mockPush, mockPrefetch, mockTrack } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockPrefetch: vi.fn(),
  mockTrack: vi.fn(),
}));

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isSignedIn: false }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, prefetch: mockPrefetch }),
}));

vi.mock('@/constants/app', async importOriginal => ({
  ...(await importOriginal<typeof import('@/constants/app')>()),
  BASE_URL: 'https://staging.jov.ie',
}));

vi.mock('@/lib/analytics', () => ({ track: mockTrack }));

import { ClaimHandleForm } from './ClaimHandleForm';

beforeEach(() => {
  mockPush.mockReset();
  mockPrefetch.mockReset();
  mockTrack.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ available: true }),
    })
  );
});

function getInput() {
  return screen.getByRole('textbox', { name: /choose your handle/i });
}

describe('ClaimHandleForm', () => {
  it('draws the handle field inside a CompositeField that owns the focus ring', async () => {
    const { container } = render(<ClaimHandleForm />);

    expect(screen.getByText('jov.ie/')).toBeVisible();
    const input = getInput();
    expect(input).toHaveAttribute('data-host-drawn');
    expect(input).toHaveClass('system-b-claim-handle-input');
    // The row owns the ring, so it follows the row radius; the input paints
    // no square ring of its own.
    expect(input).not.toHaveClass('focus-ring-themed');
    const row = input.closest('[data-component="composite-field"]');
    expect(row).not.toBeNull();
    expect(row?.parentElement).toBe(screen.getByTestId('claim-handle-form'));
    expect(input.className).not.toMatch(/bg-|text-|placeholder:/);
    await expectNoA11yViolations(container);
  });

  it('lowercases typed input and shows a validation error for short handles', async () => {
    const user = userEvent.setup();
    const { container } = render(<ClaimHandleForm />);

    await user.type(getInput(), 'AB');
    expect(getInput()).toHaveValue('ab');
    expect(getInput()).toHaveAttribute('aria-invalid', 'true');
    expect(
      screen.getByText(/Handle must be at least 3 characters/i)
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('focuses the field and does not navigate when submitted empty', async () => {
    const user = userEvent.setup();
    render(<ClaimHandleForm />);

    await user.click(screen.getByRole('button', { name: 'Claim' }));
    expect(getInput()).toHaveFocus();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('sends a signed-out visitor to signup with the handle and tracks the submit', async () => {
    const user = userEvent.setup();
    render(
      <ClaimHandleForm
        submitTracking={{
          eventName: 'landing_cta_claim_handle',
          section: 'final_cta',
        }}
      />
    );

    await user.type(getInput(), 'newartist');
    await user.click(screen.getByRole('button', { name: /^Claim/ }));

    expect(mockTrack).toHaveBeenCalledWith('landing_cta_claim_handle', {
      section: 'final_cta',
      handle: 'newartist',
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    const target = String(mockPush.mock.calls[0]?.[0]);
    expect(target).toContain('/signup');
    expect(decodeURIComponent(target)).toContain('handle=newartist');
  });

  it('reports the typed handle to the parent', () => {
    const onHandleChange = vi.fn();
    render(<ClaimHandleForm onHandleChange={onHandleChange} />);

    fireEvent.change(getInput(), { target: { value: 'abc' } });
    expect(onHandleChange).toHaveBeenLastCalledWith('abc');
  });
});
