import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { WelcomePageView, type WelcomePageViewProps } from './ChatWelcomePage';

const NOW = new Date('2026-12-26T12:00:00Z');
const PAGE: WelcomePageViewProps = {
  name: 'Ivo Lindqvist',
  username: 'ivo',
  avatarUrl: null,
  isPublic: false,
  stage: 'proof_needed',
  platforms: ['spotify', 'instagram'],
  now: NOW,
  releases: [
    {
      id: 'r1',
      title: 'North Window',
      artworkUrl: null,
      releaseDate: '2027-01-15T00:00:00.000Z',
      releaseType: 'single',
    },
    {
      id: 'r2',
      title: 'Night Ferry',
      artworkUrl: null,
      releaseDate: '2025-03-01T00:00:00.000Z',
      releaseType: 'album',
    },
  ],
};

const view = (props: Partial<WelcomePageViewProps> = {}) =>
  renderWithQueryClient(<WelcomePageView {...PAGE} {...props} />);

describe('WelcomePageView', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows their page and one next step while it is private', async () => {
    const { container } = view();

    expect(
      screen.getByRole('heading', {
        name: 'Your page is ready, Ivo Lindqvist.',
      })
    ).toBeVisible();
    expect(screen.getByText('Out January 15')).toBeVisible();
    expect(screen.getByText('Album')).toBeVisible();
    expect(screen.getByText('Private for now')).toBeVisible();
    // One thing to press, and no code for a page nobody can open.
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(
      screen.getByRole('link', { name: 'Confirm It’s You' })
    ).toHaveAttribute('href', expect.stringContaining('state=status'));
    expect(screen.queryByTestId('chat-welcome-page-qr')).toBeNull();
    await userEvent.tab();
    expect(
      screen.getByRole('link', { name: 'Confirm It’s You' })
    ).toHaveFocus();
    await expectNoA11yViolations(container);
  });

  it('opens the page and adds a code to scan once it is live', async () => {
    const { container } = view({ isPublic: true, stage: 'approved' });

    expect(
      screen.getByRole('heading', { name: 'Your page is live, Ivo Lindqvist.' })
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'See Your Page' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/ivo$/)
    );
    expect(screen.getByTestId('chat-welcome-page-qr')).toHaveTextContent(
      'Scan to see it on your phone'
    );
    expect(screen.queryByText('Private for now')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it.each([
    ['more_proof_needed', 'Confirm It’s You'],
    ['being_checked', 'See Where It Stands'],
    ['not_confirmed', 'See What You Can Do'],
  ] as const)('says where a %s claim stands', (stage, action) => {
    view({ stage });
    expect(screen.getByRole('link', { name: action })).toBeVisible();
  });

  it('asks for nothing when a private page has no open claim', () => {
    view({ stage: null });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Private for now')).toBeVisible();
  });

  it('lets the covers share their row at any width', () => {
    const { container } = view();
    const covers = container.querySelectorAll('li [data-artwork-frame]');
    expect(covers).toHaveLength(2);
    // A fixed inline size made two covers overlap on a phone.
    for (const cover of covers) {
      expect(cover).toHaveClass('w-full');
      expect(cover).not.toHaveAttribute('style');
    }
  });

  it('distinguishes unavailable releases from a confirmed empty catalog', () => {
    const { rerender } = view({ releases: undefined });
    expect(
      screen.getByText('Recent releases are unavailable right now.')
    ).toBeInTheDocument();
    rerender(<WelcomePageView {...PAGE} releases={[]} />);
    expect(
      screen.queryByText('Recent releases are unavailable right now.')
    ).toBeNull();
  });

  it('holds the covers’ place while they load, and drops an empty row', () => {
    const { rerender } = view({ releases: null });
    expect(screen.getByRole('list')).toBeInTheDocument();
    rerender(<WelcomePageView {...PAGE} releases={[]} />);
    expect(screen.queryByRole('list')).toBeNull();
  });
});
