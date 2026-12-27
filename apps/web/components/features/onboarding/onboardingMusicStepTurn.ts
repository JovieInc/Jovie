import type { UIMessage } from 'ai';
import { ONBOARDING_WIDGET_EVENTS } from '@/lib/chat/onboarding-script/widget-events';
import { extractSpotifyArtistId } from '@/lib/spotify/artist-id';
import {
  artistFromConfirmedOutput,
  artistFromSelection,
  getMessageText,
  getToolParts,
  hasWidgetEvent,
  isArtistConfirmedOutput,
} from './onboardingChatHelpers';
import type { OnboardingProfileArtist } from './onboardingProfileRailState';
import type { OnboardingArtistSelection } from './onboardingToolArtifactTypes';

/**
 * How the script bank's ownership lines open, so /start recognizes a blocked
 * artist without loading the bank. The music-step test checks both lines.
 */
const OWNERSHIP_CONFLICT =
  /^This (?:artist already has a Jovie profile|account is already linked to)\b/;

export interface MusicStepView {
  /** Null while a pasted link is still being read. */
  readonly artist: OnboardingProfileArtist | null;
  readonly loading: boolean;
  /** A routing hint only. The claim route checks ownership again. */
  readonly unclaimed?: boolean;
  readonly conflict: string | null;
}

/** The artist the visitor turned down, and the name step 1 reopens with. */
export interface RejectedArtist {
  readonly id: string;
  readonly query: string;
}

function readPickedArtistId(message: UIMessage | undefined): string | null {
  if (message?.role !== 'user') return null;
  const metadata = message.metadata as
    | { readonly spotifyArtistId?: unknown }
    | undefined;
  if (typeof metadata?.spotifyArtistId === 'string')
    return metadata.spotifyArtistId;
  const link = /https?:\/\/open\.spotify\.com\/\S+/i.exec(
    getMessageText(message)
  )?.[0];
  return link ? extractSpotifyArtistId(link) : null;
}

function answersWho(message: UIMessage): boolean {
  return (
    readPickedArtistId(message) !== null ||
    hasWidgetEvent([message], ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE)
  );
}

/** The visitor's latest answer to step 1: an artist pick or the way out. */
export function findLastWhoAnswer(
  messages: readonly UIMessage[]
): UIMessage | undefined {
  return messages.findLast(answersWho);
}

/**
 * Leaves out turns about an artist the visitor then replaced or turned down,
 * so its handle card can no longer be kept.
 */
export function dropSupersededArtistTurns(
  messages: readonly UIMessage[]
): UIMessage[] {
  const last = messages.findLastIndex(answersWho);
  let superseded = false;
  return messages.filter((message, index) => {
    if (message.role === 'user')
      superseded = index < last && answersWho(message);
    return !superseded;
  });
}

/**
 * Step 2 sits between an artist pick and everything after it: it opens while
 * the server confirms the pick and stays until the visitor answers. A later
 * message means the visitor already moved on, so a return never repeats it.
 */
export function deriveMusicStep({
  messages,
  selectedArtist,
  answeredArtistId,
  isBusy,
}: Readonly<{
  messages: readonly UIMessage[];
  selectedArtist: OnboardingArtistSelection | null;
  /** The artist already accepted or turned down on this visit. */
  answeredArtistId: string | null;
  isBusy: boolean;
}>): MusicStepView | null {
  const lastUserIndex = messages.findLastIndex(
    message => message.role === 'user'
  );
  const lastUser = messages[lastUserIndex];

  for (const message of messages.slice(lastUserIndex + 1)) {
    for (const part of getToolParts(message)) {
      const { output } = part;
      if (!isArtistConfirmedOutput(output)) continue;
      const picked =
        selectedArtist?.id === output.spotifyArtistId ? selectedArtist : null;
      const artist =
        artistFromConfirmedOutput(output) ?? artistFromSelection(picked);
      if (!artist || artist.id === answeredArtistId) return null;
      const text = getMessageText(message).trim();
      return {
        artist,
        loading: false,
        ...('unclaimed' in output && output.unclaimed === true
          ? { unclaimed: true }
          : {}),
        conflict: OWNERSHIP_CONFLICT.test(text) ? text : null,
      };
    }
  }

  const pickedId = readPickedArtistId(lastUser);
  if (!isBusy || !pickedId) return null;
  return {
    artist: artistFromSelection(
      selectedArtist?.id === pickedId ? selectedArtist : null
    ),
    loading: true,
    conflict: null,
  };
}
