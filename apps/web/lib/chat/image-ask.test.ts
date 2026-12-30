import { describe, expect, it } from 'vitest';
import { resolveAlbumArtCapability } from './album-art-capability';
import { coverArtNeedsFixedReply, retouchNeedsFixedReply } from './image-ask';
import { resolveRetouchCapability } from './retouch-capability';

const cover = { text: 'Make cover art for Night Bus' };
const photo = { text: 'Retouch this press photo' };
const coverOff = resolveAlbumArtCapability({
  featureEnabled: true,
  providerConfigured: false,
  entitlements: null,
});
const photoOff = resolveRetouchCapability({
  entitlements: null,
  provisioned: false,
});

describe('who answers an ask for a picture', () => {
  it('lets the model write the brief while a kind of picture is off', () => {
    expect(coverArtNeedsFixedReply(coverOff, cover, false)).toBe(false);
    expect(retouchNeedsFixedReply(photoOff, photo, false)).toBe(false);
  });

  it('keeps the fixed sentence for an outage once it is on', () => {
    expect(coverArtNeedsFixedReply(coverOff, cover, true)).toBe(true);
    expect(retouchNeedsFixedReply(photoOff, photo, true)).toBe(true);
    expect(coverArtNeedsFixedReply(coverOff, photo, true)).toBe(false);
  });
});
