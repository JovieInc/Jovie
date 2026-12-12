import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFILE_PAC_ASSIGNMENT } from '@/lib/flags/profile-pac';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { Artist } from '@/types/db';
import { ProfilePacCard } from './ProfilePacCard';

const mockUseTrackAudioPlayer = vi.hoisted(() => vi.fn());
const mockGetCaptureDismissalStatus = vi.hoisted(() => vi.fn());
const mockSubscribeToNotifications = vi.hoisted(() => vi.fn());

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () => ({
  useTrackAudioPlayer: () => mockUseTrackAudioPlayer(),
}));

vi.mock('@/features/profile/usePacEvents', () => ({
  usePacEvents: () => ({
    exposureRef: vi.fn(),
    emit: vi.fn(),
    createPlayTracker: () => ({
      onPlay: vi.fn(),
      onPause: vi.fn(),
      onTick: vi.fn(),
      onComplete: vi.fn(),
    }),
  }),
}));

vi.mock('@/lib/profile/capture-dismissal-client', () => ({
  getCaptureDismissalStatus: mockGetCaptureDismissalStatus,
  invalidateCaptureDismissalStatus: vi.fn(),
  handleCaptureDismissalResponse: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/notifications/client', () => ({
  subscribeToNotifications: mockSubscribeToNotifications,
}));

const artist = {
  id: 'artist-1',
  handle: 'tim',
  name: 'Tim White',
  image_url: '/artist.jpg',
} as Artist;

const release = {
  title: 'Never Say A Word',
  slug: 'never-say-a-word',
  artworkUrl: '/art.jpg',
  previewUrl: '/preview.mp3',
};

function renderCard(
  overrides: Partial<React.ComponentProps<typeof ProfilePacCard>> = {}
) {
  return render(
    <ProfilePacCard
      artist={artist}
      release={release}
      assignment={DEFAULT_PROFILE_PAC_ASSIGNMENT}
      layout='profile-landscape'
      renderMode='interactive'
      captureEnabled
      {...overrides}
    />
  );
}

beforeEach(() => {
  mockGetCaptureDismissalStatus.mockReset();
  mockGetCaptureDismissalStatus.mockResolvedValue(null);
  mockSubscribeToNotifications.mockReset();
  mockUseTrackAudioPlayer.mockReturnValue({
    playbackState: {
      activeTrackId: null,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
    },
    toggleTrack: vi.fn(),
    seek: vi.fn(),
  });
});

describe('ProfilePacCard certificate', () => {
  it('keeps the idle card axe-clean', async () => {
    const { container } = renderCard();
    expect(screen.getByTestId('profile-pac')).toHaveAttribute(
      'data-state',
      'idle'
    );
    await expectNoA11yViolations(container);
  });

  it.each(['prompt', 'submitting', 'error'] as const)(
    'keeps the %s capture state axe-clean',
    async state => {
      const { container } = renderCard({ initialState: state });
      expect(screen.getByTestId('profile-pac')).toHaveAttribute(
        'data-state',
        state
      );
      await expectNoA11yViolations(container);
    }
  );

  it('keeps the typed email and focus across a parent re-render and Escape', async () => {
    const user = userEvent.setup();
    const { rerender } = renderCard({ initialState: 'prompt' });
    const field = screen.getByLabelText(/Email address for Tim White updates/);

    await user.type(field, 'fan@example.com');
    expect(field).toHaveValue('fan@example.com');
    expect(field).toHaveFocus();

    rerender(
      <ProfilePacCard
        artist={artist}
        release={release}
        assignment={DEFAULT_PROFILE_PAC_ASSIGNMENT}
        layout='profile-landscape'
        renderMode='interactive'
        captureEnabled
        initialState='prompt'
      />
    );
    expect(field).toHaveValue('fan@example.com');
    expect(field).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(field).toHaveValue('fan@example.com');
  });
});
