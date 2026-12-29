import { expect, it, vi } from 'vitest';
import { postJsonBeacon } from './json-beacon';
import { trackSmartLinkTap } from './smart-link-tap';

vi.mock('./json-beacon', () => ({ postJsonBeacon: vi.fn() }));

const tracking = {
  contentType: 'track',
  contentId: 'abcd2345',
  smartLinkViewId: 'view-1',
} as const;

it.each([null, 'artist'])(
  'sends one service tap for a link with handle %s',
  handle => {
    vi.clearAllMocks();
    trackSmartLinkTap(
      handle,
      tracking,
      'spotify',
      'link',
      new URLSearchParams()
    );
    expect(postJsonBeacon).toHaveBeenCalledExactlyOnceWith(
      '/api/track',
      expect.objectContaining({
        handle,
        smartLinkViewId: 'view-1',
        target: 'spotify',
      }),
      expect.any(Function)
    );
  }
);

it('requires a handle for ordinary releases without a link view', () => {
  vi.clearAllMocks();
  trackSmartLinkTap(
    null,
    { contentType: 'track', contentId: 'track-id' },
    'spotify',
    'link',
    new URLSearchParams()
  );
  expect(postJsonBeacon).not.toHaveBeenCalled();
});

it('keeps the inbound campaign and link path on the service tap', () => {
  vi.clearAllMocks();
  const original = location.href;
  try {
    history.replaceState(
      null,
      '',
      '/l/abcd2345?utm_source=instagram&key=private'
    );
    trackSmartLinkTap(null, tracking, 'spotify', 'link');
    expect(postJsonBeacon).toHaveBeenCalledExactlyOnceWith(
      '/api/track',
      expect.objectContaining({
        context: expect.objectContaining({ smartLinkPath: '/l/abcd2345' }),
        utmParams: { utm_source: 'instagram' },
      }),
      expect.any(Function)
    );
  } finally {
    history.replaceState(null, '', original);
  }
});

it('attributes the service tap after handoff, excluding automatic redirects', () => {
  vi.clearAllMocks();
  const id = 'fcef5e78-9357-4034-b484-5a7a9a16ef44';
  const release = { contentType: 'release', contentId: 'release-id' } as const;
  const original = location.href;
  try {
    history.replaceState(null, '', '/artist/record#link-view=' + id);
    trackSmartLinkTap('artist', release, 'spotify', 'link');
    trackSmartLinkTap('artist', release, 'spotify', 'preferred_dsp');
    expect(
      vi.mocked(postJsonBeacon).mock.calls.map(call => call[1])
    ).toMatchObject([{ smartLinkViewId: id }, { smartLinkViewId: undefined }]);
  } finally {
    history.replaceState(null, '', original);
  }
});
