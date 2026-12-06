import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OnboardingHandleCheckCard } from '@/components/features/onboarding/OnboardingToolArtifacts';
import { PACER_TIMING } from '@/lib/pacer/hooks/timing';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('checks the proposal immediately and waits for a pause before checking the typed handle', async () => {
  vi.useFakeTimers();
  const editedResponse = Promise.withResolvers<Response>();
  const fetchHandle = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ available: true }))
    .mockReturnValue(editedResponse.promise);
  vi.stubGlobal('fetch', fetchHandle);

  const queryClient = new QueryClient();
  const onConfirmHandle = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <OnboardingHandleCheckCard
        state='output-available'
        output={{ action: 'check_handle', handle: 'proposedartist' }}
        onConfirmHandle={onConfirmHandle}
      />
    </QueryClientProvider>
  );

  expect(fetchHandle).toHaveBeenCalledTimes(1);
  expect(fetchHandle.mock.calls[0]?.[0]).toBe(
    '/api/handle/check?handle=proposedartist'
  );
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByText('is available')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Change Handle' }));
  const input = screen.getByRole('textbox', { name: 'Edit Proposed Handle' });
  for (const suffix of ['a', 'ab', 'abc', 'abcd', 'abcde']) {
    fireEvent.change(input, { target: { value: `proposedartist${suffix}` } });
    await act(() => vi.advanceTimersByTimeAsync(25));
  }

  const wait = PACER_TIMING.VALIDATION_DEBOUNCE_MS;
  await act(() => vi.advanceTimersByTimeAsync(wait - 26));
  expect(fetchHandle).toHaveBeenCalledTimes(1);
  expect(screen.getByText('is being checked')).toBeInTheDocument();
  const confirmButton = screen.getByTestId('onboarding-confirm-handle');
  expect(confirmButton).toBeDisabled();

  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(fetchHandle).toHaveBeenCalledTimes(2);
  expect(fetchHandle.mock.calls[1]?.[0]).toBe(
    '/api/handle/check?handle=proposedartistabcde'
  );
  expect(screen.getByText('is being checked')).toBeInTheDocument();
  expect(confirmButton).toBeDisabled();

  editedResponse.resolve(Response.json({ available: true }));
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByText('is available')).toBeInTheDocument();
  expect(confirmButton).toBeEnabled();
  fireEvent.click(confirmButton);
  expect(onConfirmHandle).toHaveBeenCalledWith('proposedartistabcde');
});
