import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryShareDropSurface } from './LibraryShareDropSurface';
import { WEB171_DROP_VIEW } from './LibraryShareDropSurface.stories';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockReset();
});

// What the server sends while a drop is locked: no contents.
const lockedView = {
  ...WEB171_DROP_VIEW,
  requiresPassphrase: true,
  assets: [],
};
const openView = { ...WEB171_DROP_VIEW, requiresPassphrase: true };

describe('LibraryShareDropSurface certificate', () => {
  it('unlocks a passphrase drop and refreshes the route', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { container, rerender } = render(
      <LibraryShareDropSurface view={lockedView} initialUnlocked={false} />
    );
    refresh.mockImplementation(() =>
      rerender(<LibraryShareDropSurface view={openView} initialUnlocked />)
    );
    await expectNoA11yViolations(container);

    const field = screen.getByLabelText('Passphrase');
    await user.type(field, 'open sesame');
    expect(field).toHaveValue('open sesame');
    await user.click(screen.getByRole('button', { name: 'Unlock files' }));

    await waitFor(() =>
      expect(screen.getByTestId('library-share-drop-surface')).toBeVisible()
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/library/share-drops/drop-token/unlock',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ passphrase: 'open sesame' }),
      })
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('keeps the gate and shows an error for a wrong passphrase', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 403 }))
    );
    const { container } = render(
      <LibraryShareDropSurface view={lockedView} initialUnlocked={false} />
    );

    await user.type(screen.getByLabelText('Passphrase'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Unlock files' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Incorrect passphrase. Try again.'
    );
    expect(screen.queryByTestId('library-share-drop-surface')).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it.each([
    ['tries run out', 429, 'Too many attempts. Try again in a few minutes.'],
    ['the attempt check is down', 503, 'Something went wrong. Try again.'],
    ['the server fails', 500, 'Something went wrong. Try again.'],
  ])('says what happened when %s', async (_name, status, message) => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status }))
    );
    const { container } = render(
      <LibraryShareDropSurface view={lockedView} initialUnlocked={false} />
    );

    await user.type(screen.getByLabelText('Passphrase'), 'guess');
    await user.click(screen.getByRole('button', { name: 'Unlock files' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(alert).not.toHaveTextContent(/incorrect/i);
    expect(screen.getByLabelText('Passphrase')).toBeEnabled();
    expect(refresh).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('recovers from a dropped request without a reload', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <LibraryShareDropSurface view={lockedView} initialUnlocked={false} />
    );

    await user.type(screen.getByLabelText('Passphrase'), 'open sesame');
    await user.click(screen.getByRole('button', { name: 'Unlock files' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not reach Jovie. Check your connection and try again.'
    );
    expect(screen.getByLabelText('Passphrase')).toBeEnabled();
    expect(screen.getByLabelText('Passphrase')).toHaveValue('open sesame');

    await user.click(screen.getByRole('button', { name: 'Unlock files' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('tells the visitor an expired drop needs a fresh link', async () => {
    const { container } = render(
      <LibraryShareDropSurface
        view={{ ...WEB171_DROP_VIEW, isExpired: true }}
        initialUnlocked
      />
    );

    expect(
      screen.getByRole('heading', { name: 'This Link Has Expired' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(`Ask ${WEB171_DROP_VIEW.artistName} for a fresh link.`)
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders an empty drop and a right-to-left drop axe-clean', async () => {
    const { container, rerender } = render(
      <LibraryShareDropSurface
        view={{ ...WEB171_DROP_VIEW, assets: [] }}
        initialUnlocked
      />
    );
    expect(screen.getByTestId('library-share-empty')).toBeInTheDocument();
    await expectNoA11yViolations(container);

    rerender(
      <div dir='rtl' lang='ar'>
        <LibraryShareDropSurface
          view={{ ...WEB171_DROP_VIEW, title: 'مجموعة الصحافة' }}
          initialUnlocked
        />
      </div>
    );
    expect(screen.getByText('مجموعة الصحافة')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
