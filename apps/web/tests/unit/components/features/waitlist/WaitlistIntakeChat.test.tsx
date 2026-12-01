import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());

vi.mock('@clerk/nextjs', () => ({
  SignOutButton: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('@/features/auth', () => ({
  AuthLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

global.fetch = fetchMock as unknown as typeof fetch;

import { WaitlistIntakeChat } from '@/components/features/waitlist/WaitlistIntakeChat';

let user: ReturnType<typeof userEvent.setup>;

async function answerRequired(value: string, final = false) {
  const input = screen.getByRole('textbox');
  await user.clear(input);
  await user.click(input);
  await user.paste(value);
  await user.click(
    screen.getByRole('button', {
      name: final ? /save request/i : /send answer/i,
    })
  );
}

describe('WaitlistIntakeChat', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    user = userEvent.setup();
  });

  it('does not advance required steps on incomplete ack answers', async () => {
    render(<WaitlistIntakeChat userEmail='artist@example.com' />);

    const input = screen.getByRole('textbox');
    await user.clear(input);
    await user.type(input, 'k');
    await user.click(screen.getByRole('button', { name: /send answer/i }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/real answer|short acks|real handle/i);
    expect(fetchMock).not.toHaveBeenCalled();

    // JOV-6773: the validation error renders on the error token, not raw red-*.
    expect(alert.className).toContain('text-error');
    expect(alert.className).not.toMatch(/\bred-\d/);
  });

  it('keeps answers available for an explicit retry after a rate-limited submission', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          outcome: 'rate_limited',
          code: 'rate_limited',
          error: 'Too many onboarding attempts. Please try again in 1 hour.',
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(<WaitlistIntakeChat userEmail='artist@example.com' />);

    await answerRequired('artist');
    await answerRequired('https://instagram.com/artist');
    await user.click(screen.getByRole('button', { name: /skip/i }));
    await user.click(screen.getByRole('button', { name: /skip/i }));
    await answerRequired('A new single rollout');
    await answerRequired('Keeping assets organized');
    await answerRequired('Launch with less manual follow-up', true);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onboarding/intake',
      expect.objectContaining({ method: 'POST' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Give it a moment' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your answers are still on this device\./)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your request could not be saved' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      screen.getByRole('textbox', {
        name: 'What would make Jovie obviously useful for you this quarter?',
      })
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const submittedPayload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(submittedPayload.waitlist.primarySocialUrl).toBe(
      'https://instagram.com/artist'
    );
    expect(submittedPayload.metadata).toEqual({
      requestedHandle: 'artist',
      currentWorkflow: 'A new single rollout',
      biggestBlocker: 'Keeping assets organized',
      launchGoal: 'Launch with less manual follow-up',
    });

    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, outcome: 'already_waitlisted' })
    );
    await answerRequired('Launch with less manual follow-up', true);
    expect(
      await screen.findByRole('heading', { name: 'Request Saved' })
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryPayload = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(retryPayload.waitlist).toEqual(submittedPayload.waitlist);
    expect(retryPayload.metadata).toEqual(submittedPayload.metadata);
    expect(
      retryPayload.transcript.filter(
        (entry: { questionId: string }) => entry.questionId === 'launchGoal'
      )
    ).toEqual([
      expect.objectContaining({
        answer: 'Launch with less manual follow-up',
        skipped: false,
      }),
    ]);
    expect(retryPayload.transcript.slice(0, -1)).toEqual(
      submittedPayload.transcript.slice(0, -1)
    );
  });
});
