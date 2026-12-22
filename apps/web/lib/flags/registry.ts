import 'server-only';
import { type Flag, flag, getProviderData } from 'flags/next';
import {
  APP_FLAG_DEFAULTS,
  APP_FLAG_DESCRIPTIONS,
  APP_FLAG_KEYS,
  type AppFlagName,
  type ProfileAlertOptInVariant,
  type SubscribeCTAVariant,
  type TeleprompterShowcaseVariant,
} from './contracts';
import {
  DEFAULT_PROFILE_PAC_ASSIGNMENT,
  type ProfilePacAssignment,
} from './profile-pac';

// The Statsig server SDK loads a native addon when it is first imported. Only
// the variant flags below read it, so load it when one of them is decided
// instead of on every route that reads a boolean app flag (the app shell).
const loadStatsig = () => import('./statsig');

type FlagEntities = {
  userId: string | null;
};

function buildBooleanFlag(flagName: AppFlagName): Flag<boolean> {
  const defaultValue = APP_FLAG_DEFAULTS[flagName];

  return flag<boolean>({
    key: APP_FLAG_KEYS[flagName],
    defaultValue,
    description: APP_FLAG_DESCRIPTIONS[flagName],
    options: [
      { label: 'Off', value: false },
      { label: 'On', value: true },
    ],
    async decide() {
      return defaultValue;
    },
  });
}

export const APP_FLAG_REGISTRY = {
  YOUTUBE_WORKSPACE_NAV: buildBooleanFlag('YOUTUBE_WORKSPACE_NAV'),
  JOVIE_WORK_NAV: buildBooleanFlag('JOVIE_WORK_NAV'),
  BILLING_UPGRADE_DIRECT: buildBooleanFlag('BILLING_UPGRADE_DIRECT'),
  SMARTLINK_PRE_SAVE: buildBooleanFlag('SMARTLINK_PRE_SAVE'),
  IOS_APPLE_MUSIC_PRIORITY: buildBooleanFlag('IOS_APPLE_MUSIC_PRIORITY'),
  SPOTIFY_OAUTH: buildBooleanFlag('SPOTIFY_OAUTH'),
  STRIPE_CONNECT_ENABLED: buildBooleanFlag('STRIPE_CONNECT_ENABLED'),
  PLAYLIST_ENGINE: buildBooleanFlag('PLAYLIST_ENGINE'),
  ALBUM_ART_GENERATION: buildBooleanFlag('ALBUM_ART_GENERATION'),
  CHAT_JANK_MONITOR: buildBooleanFlag('CHAT_JANK_MONITOR'),
  APPLE_WALLET_PROFILE_PASS: buildBooleanFlag('APPLE_WALLET_PROFILE_PASS'),
  RELEASE_PLAN_DEMO: buildBooleanFlag('RELEASE_PLAN_DEMO'),
  RELEASE_TO_REVENUE_AUTOPILOT: buildBooleanFlag(
    'RELEASE_TO_REVENUE_AUTOPILOT'
  ),
  AI_CONNECTORS_BETA: buildBooleanFlag('AI_CONNECTORS_BETA'),
  MERCH_MVP: buildBooleanFlag('MERCH_MVP'),
  BULK_PRESS_PHOTO_IMPORT: buildBooleanFlag('BULK_PRESS_PHOTO_IMPORT'),
  TELEPROMPTER_RECORDING: buildBooleanFlag('TELEPROMPTER_RECORDING'),
  PROFILE_SEARCH_MONITORING: buildBooleanFlag('PROFILE_SEARCH_MONITORING'),
  ONBOARDING_WOW_TASK_QUEUE: buildBooleanFlag('ONBOARDING_WOW_TASK_QUEUE'),
  PAID_WELCOME_EMAIL: buildBooleanFlag('PAID_WELCOME_EMAIL'),
  AGENT_PROFILE_CREATE: buildBooleanFlag('AGENT_PROFILE_CREATE'),
  CREATOR_FINANCE: buildBooleanFlag('CREATOR_FINANCE'),
  VISIBILITY_AUDIT_OFFER: buildBooleanFlag('VISIBILITY_AUDIT_OFFER'),
  OUTBOUND_DOGFOOD_GATE: buildBooleanFlag('OUTBOUND_DOGFOOD_GATE'),
  OUTBOUND_COLD_DRAFTS: buildBooleanFlag('OUTBOUND_COLD_DRAFTS'),
  KIT_LIBRARY: buildBooleanFlag('KIT_LIBRARY'),
} as const satisfies Record<AppFlagName, Flag<boolean>>;

export const SUBSCRIBE_CTA_VARIANT_FLAG = flag<
  SubscribeCTAVariant,
  FlagEntities
>({
  key: 'experiment_subscribe_cta_variant',
  defaultValue: 'two_step',
  description: 'Subscribe CTA experiment variant',
  options: ['two_step', 'inline'],
  async decide({ entities }) {
    return (await loadStatsig()).getSubscribeCTAVariantValue(
      entities?.userId ?? null
    );
  },
});

export const PROFILE_ALERT_OPTIN_VARIANT_FLAG = flag<
  ProfileAlertOptInVariant,
  FlagEntities
>({
  key: 'profile_alert_optin_cta_variant',
  defaultValue: 'button',
  description: 'Public profile alert opt-in CTA variant',
  options: ['button', 'toggle'],
  async decide({ entities }) {
    return (await loadStatsig()).getProfileAlertOptInVariantValue(
      entities?.userId ?? null
    );
  },
});

export const PROFILE_PAC_VARIANT_SLOTS_FLAG = flag<
  ProfilePacAssignment,
  FlagEntities
>({
  key: 'profile_pac_variant_slots',
  defaultValue: {
    ...DEFAULT_PROFILE_PAC_ASSIGNMENT,
  },
  description:
    'Public profile Primary Action Card variant slots: S1 copy/trigger, S2 monetization, cold-visitor tab bar, capture dismiss affordance',
  options: [{ label: 'Default', value: DEFAULT_PROFILE_PAC_ASSIGNMENT }],
  async decide({ entities }) {
    return (await loadStatsig()).getProfilePacAssignmentValue(
      entities?.userId ?? null
    );
  },
});

export const TELEPROMPTER_SHOWCASE_VARIANT_FLAG = flag<
  TeleprompterShowcaseVariant,
  FlagEntities
>({
  key: 'experiment_teleprompter_showcase',
  defaultValue: 'direct',
  description:
    'Teleprompter showcase interstitial A/B — direct recorder vs bento primer',
  options: ['interstitial', 'direct'],
  async decide({ entities }) {
    return (await loadStatsig()).getTeleprompterShowcaseVariantValue(
      entities?.userId ?? null
    );
  },
});

export const APP_FLAG_PROVIDER_DATA = getProviderData(APP_FLAG_REGISTRY);
