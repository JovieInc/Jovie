import type {
  ProfileMode,
  ProfilePrimaryTab,
  ProfileSurfacePresentation,
} from '@/features/profile/contracts';
import type { DrawerView } from '@/features/profile/ProfileUnifiedDrawer';
import type { PublicRelease } from '@/features/profile/releases/types';
import type { ProfileAlertOptInVariant } from '@/lib/flags/contracts';
import type { EntityMentionSegment } from '@/lib/profile/entity-mentions';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { AvatarSize } from '@/lib/utils/avatar-sizes';
import type { PublicContact } from '@/types/contacts';
import type { Artist, LegacySocialLink } from '@/types/db';
import type { NotificationContentType } from '@/types/notifications';
import type { PressPhoto } from '@/types/press-photos';

export interface ProfileDesktopSurfaceProps {
  readonly presentation?: ProfileSurfacePresentation;
  readonly artist: Artist;
  readonly socialLinks: LegacySocialLink[];
  readonly contacts: PublicContact[];
  readonly showPayButton?: boolean;
  readonly latestRelease?: {
    readonly title: string;
    readonly slug: string;
    readonly artworkUrl: string | null;
    readonly releaseDate: Date | string | null;
    readonly revealDate?: Date | string | null;
    readonly releaseType: string;
  } | null;
  readonly profileSettings?: {
    readonly showOldReleases?: boolean;
  } | null;
  readonly alertOptInVariant?: ProfileAlertOptInVariant;
  /**
   * False while the per-user experiment assignment is still resolving.
   * Variant-dependent fan-capture CTAs stay inert until this is true so the
   * assigned control never morphs post-paint.
   */
  readonly visitorAssignmentResolved?: boolean;
  readonly allowFanCapture?: boolean;
  readonly genres?: string[] | null;
  readonly pressPhotos?: PressPhoto[];
  readonly allowPhotoDownloads?: boolean;
  /** Selected-credits segments for the About destination (JOV-6199). */
  readonly creditSegments?: readonly EntityMentionSegment[];
  readonly photoDownloadSizes?: AvatarSize[];
  readonly tourDates?: TourDateViewModel[];
  readonly viewerCountryCode?: string | null;
  readonly releases?: readonly PublicRelease[];
  readonly catalogLoadFailed?: boolean;
  readonly drawerOpen: boolean;
  readonly drawerView: DrawerView;
  readonly activeMode?: ProfileMode;
  readonly onModeSelect?: (mode: ProfilePrimaryTab) => void;
  readonly onAlertsModalClose?: () => void;
  readonly onDrawerOpenChange: (open: boolean) => void;
  readonly onDrawerViewChange: (view: DrawerView) => void;
  readonly onOpenMenu: () => void;
  readonly onPlayClick: () => void;
  readonly onBack?: () => void;
  readonly profileHref: string;
  readonly isSubscribed?: boolean;
  readonly contentPrefs?: Record<NotificationContentType, boolean>;
  readonly onTogglePref?: (key: NotificationContentType) => void;
  readonly onUnsubscribe?: () => void;
  readonly isUnsubscribing?: boolean;
  /** Fired once the desktop surface has mounted so the layout shell can
   *  retire the compact a11y tree (JOV-6434). */
  readonly onReady?: () => void;
  readonly onOpenReleaseCredits?: () => void;
  /** The surface is server-rendered inside the display:none desktop shell on
   *  mobile so cold desktop loads paint the real composition (JOV-6452). While
   *  hidden, portaled overlays (modal drawer, auto-open alerts) stay closed. */
  readonly overlaysEnabled?: boolean;
  /** Shared with the credits popover so both anchor to the Menu button. */
  readonly menuButtonRef?: React.RefObject<HTMLButtonElement | null>;
  /** JOV-8777: free public profiles carry the Jovie mark; opt-outs suppress it. */
  readonly hideJovieBranding?: boolean;
}
