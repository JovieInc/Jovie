'use client';

import { OStroke, type OStrokeProps } from '@jovie/ui/brand/OStroke';
import type { RefObject } from 'react';
import type { ArtDecoder } from '@/components/organisms/o-presence/o-flip';
import { useNowPlayingFlip } from '@/components/organisms/o-presence/useNowPlayingFlip';

type Pose = NonNullable<OStrokeProps['pose']>;

export interface SidebarONowPlayingMarkProps {
  /** Resting pose once the flip is over (play or pause). */
  readonly pose: Pose;
  readonly artworkUrl: string | null;
  readonly userStartSeq: number;
  readonly sidebarActive: boolean;
  readonly handledSeqRef: RefObject<number>;
  readonly decode?: ArtDecoder;
}

/**
 * The O as the mini player's glyph, and the S5 flip. The card has two faces:
 * the O, and the rounded-square frame holding the album art. Turning is
 * `rotateY` on the card (compositor only); the faces never change radius.
 * Under reduced motion the faces cross-fade instead (`data-flip-mode='fade'`).
 */
export function SidebarONowPlayingMark({
  pose,
  artworkUrl,
  userStartSeq,
  sidebarActive,
  handledSeqRef,
  decode,
}: SidebarONowPlayingMarkProps) {
  const flip = useNowPlayingFlip({
    seq: userStartSeq,
    artworkUrl,
    sidebarActive,
    handledSeqRef,
    decode,
  });
  const flipping = flip.phase !== 'rest';
  return (
    <span
      className='sidebar-o-flip'
      data-sidebar-o-flip={flip.phase}
      data-flip-mode={flip.mode}
    >
      <span className='sidebar-o-flip-card'>
        <span className='sidebar-o-flip-face'>
          {/* The O turns, so while it is away from rest it is the circle. */}
          <OStroke pose={flipping ? 'circle' : pose} size={20} />
        </span>
        {flipping && flip.artUrl ? (
          <span className='sidebar-o-flip-face sidebar-o-flip-back'>
            {/* Decorative: the button's own name carries the track title. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- the decoded URL itself, so the flip never waits on a second fetch */}
            <img
              src={flip.artUrl}
              alt=''
              width={20}
              height={20}
              className='sidebar-o-flip-art'
            />
            <OStroke pose='roundedSquare' size={20} />
          </span>
        ) : null}
      </span>
    </span>
  );
}
