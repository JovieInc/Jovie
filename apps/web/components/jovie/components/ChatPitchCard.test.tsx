import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChatPitchCard } from './ChatPitchCard';

const pitch = {
  destinationLabel: 'Spotify',
  platform: 'spotify',
  target: 'playlist',
  subjectLine: 'Window',
  body: 'The rain falls. '.repeat(14).trim(),
};
const props = {
  state: 'success',
  pitch,
  releaseTitle: 'Window',
  toolCallId: 'call',
} as const;
const button = (name: string) => screen.getByRole('button', { name });
const body = () => screen.getByRole('textbox', { name: 'Pitch' });
afterEach(() => vi.unstubAllGlobals());

it('edits and copies the whole draft by keyboard, folds only on success and restores the original', async () => {
  const user = userEvent.setup();
  const write = vi
    .spyOn(navigator.clipboard, 'writeText')
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue(undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ count: 0 }))
  );
  const { container } = render(<ChatPitchCard {...props} />);
  expect(screen.queryByText('Show more')).toBeNull();
  await expectNoA11yViolations(container);
  const title = screen.getByRole('textbox', { name: 'Subject' });
  await user.clear(title);
  await user.type(title, 'Rain');
  fireEvent.change(body(), { target: { value: 'New body' } });
  await user.click(button('Copy Pitch'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/manually/i);
  expect(screen.queryByText('Pitch copied')).toBeNull();
  await user.click(button('Copy Pitch'));
  expect(write).toHaveBeenCalledWith('Subject: Rain\n\nNew body');
  expect(await screen.findByText('Pitch copied')).toBeVisible();
  await waitFor(() => expect(button('Open')).toHaveFocus());
  await user.keyboard('{Enter}');
  expect(body()).toHaveValue('New body');
  await user.click(button('Restore First Draft'));
  expect(body()).toHaveValue(pitch.body);
  expect(screen.getByLabelText('Subject')).toHaveValue('Window');
});
it('switches services on one sheet and never clips over-limit text', () => {
  render(
    <ChatPitchCard
      state='success'
      pitches={{
        spotify: 'a'.repeat(449),
        appleMusic: 'b'.repeat(270),
        generic: '',
        amazon: '',
      }}
    />
  );
  expect(screen.queryByText(/449/)).toBeNull();
  fireEvent.click(button('Apple Music'));
  expect(body()).toHaveValue('b'.repeat(270));
  expect(screen.getByText('270/300')).toBeVisible();
  fireEvent.change(body(), { target: { value: 'x'.repeat(301) } });
  expect(screen.getByText('301/300')).toBeVisible();
  fireEvent.click(button('Spotify'));
  fireEvent.click(button('Apple Music'));
  expect(body()).toHaveValue('x'.repeat(301));
});
it('waits, preserves failed drafts, and announces the server limit', async () => {
  const post = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ count: 5 }, { status: 502 }))
    .mockResolvedValueOnce(
      Response.json({ count: 6, body: 'Rain.', subjectLine: 'Rain' })
    );
  vi.stubGlobal('fetch', post);
  render(<ChatPitchCard {...props} />);
  fireEvent.click(button('Warmer'));
  expect(button('Copy Pitch')).toBeDisabled();
  expect(await screen.findByRole('alert')).toHaveTextContent(/try again/i);
  expect(body()).toHaveValue(pitch.body);
  fireEvent.click(button('Shorter'));
  await waitFor(() => expect(body()).toHaveValue('Rain.'));
  expect(screen.getByText(/6 rewrites used/i)).toBeVisible();
  expect(button('Another take')).toBeDisabled();
});

it('handles empty, loading and failed generation', async () => {
  const { container, rerender } = render(<ChatPitchCard state='success' />);
  expect(container).toBeEmptyDOMElement();
  rerender(<ChatPitchCard state='loading' />);
  expect(screen.getByRole('status')).toHaveTextContent('Generating Pitch');
  await expectNoA11yViolations(container);
  rerender(<ChatPitchCard state='error' error='The model timed out.' />);
  expect(screen.getByText('Your pitch didn’t come through')).toBeVisible();
  await expectNoA11yViolations(container);
});
it('saves on blur and rehydrates an edit without losing its first draft', async () => {
  const post = vi.fn().mockResolvedValueOnce(Response.json({ count: 2 }));
  vi.stubGlobal('fetch', post);
  const { unmount } = render(<ChatPitchCard {...props} />);
  fireEvent.change(body(), { target: { value: 'A new verse.' } });
  fireEvent.blur(body());
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  const data = JSON.parse(post.mock.calls[0][1].body);
  expect(data).toMatchObject({
    toolCallId: 'call',
    key: 'draft',
    body: 'A new verse.',
  });
  unmount();
  render(<ChatPitchCard {...props} edits={{ draft: { ...data, count: 6 } }} />);
  expect(body()).toHaveValue('A new verse.');
  expect(button('Warmer')).toBeDisabled();
  fireEvent.click(button('Restore First Draft'));
  expect(body()).toHaveValue(pitch.body);
  expect(button('Warmer')).toBeDisabled();
});
it('keeps offline changes available for retry', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ count: 0 }))
  );
  render(<ChatPitchCard {...props} />);
  fireEvent.change(body(), { target: { value: 'Still here' } });
  fireEvent.blur(body());
  fireEvent.click(await screen.findByText('Retry Save'));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(body()).toHaveValue('Still here');
});
it('says the pitch is being written and holds three lines for it', () => {
  const { container } = render(<ChatPitchCard state='loading' />);
  expect(screen.getByRole('status')).toHaveTextContent('Generating Pitch');
  expect(container.querySelectorAll('.skeleton')).toHaveLength(3);
});

it.each([undefined, 0])(
  'does not announce exhaustion for a rewrite count of %s',
  count => {
    const edits =
      count === undefined ? undefined : { draft: { ...pitch, count } };
    render(<ChatPitchCard {...props} edits={edits} />);
    expect(button('Warmer')).toBeEnabled();
    expect(screen.queryByText(/rewrites used/i)).toBeNull();
  }
);
