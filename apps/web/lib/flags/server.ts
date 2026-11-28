import 'server-only';
import { dedupe } from 'flags/next';
import { cookies } from 'next/headers';
import { isAdmin as checkAdminRole } from '@/lib/admin/roles';
import {
  APP_FLAG_DEFAULTS,
  APP_FLAG_OVERRIDE_KEYS,
  type AppFlagName,
  LEGACY_STATSIG_GATE_KEYS,
  type PartialAppFlagSnapshot,
  type ProfileAlertOptInVariant,
  type StatsigFeatureFlagsBootstrap,
  type SubscribeCTAVariant,
  type TeleprompterShowcaseVariant,
} from './contracts';
import {
  APP_FLAG_OVERRIDES_COOKIE,
  getAppFlagOverrideValue,
  parseAppFlagOverrides,
} from './overrides';
import { getFlagOverrideMap } from './overrides-store.server';
import type { ProfilePacAssignment } from './profile-pac';
import {
  APP_FLAG_REGISTRY,
  PROFILE_ALERT_OPTIN_VARIANT_FLAG,
  PROFILE_PAC_VARIANT_SLOTS_FLAG,
  SUBSCRIBE_CTA_VARIANT_FLAG,
  TELEPROMPTER_SHOWCASE_VARIANT_FLAG,
} from './registry';

const ADMIN_DEFAULT_TRUE_FLAGS = new Set<AppFlagName>(
  (Object.keys(APP_FLAG_DEFAULTS) as AppFlagName[]).filter(
    flagName =>
      flagName !== 'RELEASE_PLAN_DEMO' &&
      flagName !== 'RELEASE_TO_REVENUE_AUTOPILOT' &&
      // Unapproved workspace doors remain off for admins and customers.
      flagName !== 'YOUTUBE_WORKSPACE_NAV' &&
      flagName !== 'JOVIE_WORK_NAV' &&
      // External-recipient paid welcome stays founder-gated. Admins must
      // not receive a different default than customers (JOV-6445).
      flagName !== 'PAID_WELCOME_EMAIL' &&
      // Creator Financial Health is a release-blocking gate (JOV-4621):
      // owner-only financial data must stay dark for everyone — including
      // admins — until the privacy/correctness matrix is certified.
      flagName !== 'CREATOR_FINANCE' &&
      flagName !== 'VISIBILITY_AUDIT_OFFER' &&
      flagName !== 'OUTBOUND_DOGFOOD_GATE' &&
      flagName !== 'OUTBOUND_COLD_DRAFTS'
  )
);

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === 'production' &&
    process.env.VERCEL_ENV === 'production'
  );
}

/**
 * Personal (per-browser) cookie overrides from the dev bar are honored
 * everywhere EXCEPT production — there they only apply for admins, so an
 * admin can preview a flag in prod without changing it for any other user.
 */
async function shouldHonorPersonalOverrides(
  userId: string | null
): Promise<boolean> {
  if (!isProductionRuntime()) {
    return true;
  }
  return userId ? await checkAdminRole(userId) : false;
}

const getRequestFlagOverrides = dedupe(async () => {
  const cookieStore = await cookies();
  const rawOverrides = cookieStore.get(APP_FLAG_OVERRIDES_COOKIE)?.value;
  return parseAppFlagOverrides(
    rawOverrides ? decodeURIComponent(rawOverrides) : undefined
  );
});

export async function getAppFlagValue(
  flagName: AppFlagName,
  options?: {
    readonly userId?: string | null;
  }
): Promise<boolean> {
  // These are positive enable gates: an explicit environment false is an
  // operator stop for every audience, including staff and personal previews.
  // Read it before any dogfood shortcut. A true value still permits a personal
  // opt-out; an unset/unavailable value retains the existing default fallback.
  let envOverride: boolean | undefined;
  try {
    const envOverrides = await getFlagOverrideMap();
    envOverride = envOverrides[flagName];
  } catch {
    // Draft gating fails closed even if the cache wrapper itself is unreadable.
    if (flagName === 'OUTBOUND_DOGFOOD_GATE') return true;
    if (flagName === 'OUTBOUND_COLD_DRAFTS') return false;
    // Retain registry/default behavior for other flags.
  }
  if (envOverride === false) {
    return false;
  }

  if (await shouldHonorPersonalOverrides(options?.userId ?? null)) {
    const overrides = await getRequestFlagOverrides();
    const overrideValue = getAppFlagOverrideValue(flagName, overrides);
    if (overrideValue !== undefined) {
      return overrideValue;
    }
  }

  if (options?.userId && ADMIN_DEFAULT_TRUE_FLAGS.has(flagName)) {
    if (await checkAdminRole(options.userId)) {
      return true;
    }
  }

  // Positive environment enablement follows the personal opt-out above.
  if (envOverride !== undefined) {
    return envOverride;
  }

  // The mock release planner is a local demo. Keep it available in dev and
  // preview, and fail closed in production unless an override above published it.
  if (flagName === 'RELEASE_PLAN_DEMO' && !isProductionRuntime()) {
    return true;
  }

  if (flagName === 'OUTBOUND_DOGFOOD_GATE' && process.env.NODE_ENV === 'test') {
    return true;
  }

  return APP_FLAG_REGISTRY[flagName].run({
    identify: {
      userId: options?.userId ?? null,
    },
  });
}

export async function getAppFlagsSnapshot(options?: {
  readonly userId?: string | null;
  readonly flagNames?: readonly AppFlagName[];
}): Promise<PartialAppFlagSnapshot> {
  const userId = options?.userId ?? null;
  const flagNames =
    options?.flagNames ?? (Object.keys(APP_FLAG_REGISTRY) as AppFlagName[]);

  const resolvedEntries = await Promise.all(
    flagNames.map(async flagName => [
      flagName,
      await getAppFlagValue(flagName, { userId }),
    ])
  );

  return Object.fromEntries(resolvedEntries) as PartialAppFlagSnapshot;
}

export async function getFeatureFlagsBootstrap(
  userId: string | null
): Promise<StatsigFeatureFlagsBootstrap> {
  const gates: Record<string, boolean> = {};

  await Promise.all(
    Object.entries(LEGACY_STATSIG_GATE_KEYS).map(
      async ([flagName, gateKey]) => {
        if (!(flagName in APP_FLAG_OVERRIDE_KEYS)) {
          return;
        }

        const value = await getAppFlagValue(flagName as AppFlagName, {
          userId,
        });
        gates[gateKey] = value;
      }
    )
  );

  return { gates };
}

export async function getSubscribeCTAVariant(
  userId: string | null
): Promise<SubscribeCTAVariant> {
  return SUBSCRIBE_CTA_VARIANT_FLAG.run({
    identify: {
      userId,
    },
  });
}

export async function getProfileAlertOptInVariant(
  stableId: string | null
): Promise<ProfileAlertOptInVariant> {
  return PROFILE_ALERT_OPTIN_VARIANT_FLAG.run({
    identify: {
      userId: stableId,
    },
  });
}

export async function getProfilePacAssignment(
  stableId: string | null
): Promise<ProfilePacAssignment> {
  return PROFILE_PAC_VARIANT_SLOTS_FLAG.run({
    identify: {
      userId: stableId,
    },
  });
}

export async function getTeleprompterShowcaseVariant(
  userId: string | null
): Promise<TeleprompterShowcaseVariant> {
  return TELEPROMPTER_SHOWCASE_VARIANT_FLAG.run({
    identify: {
      userId,
    },
  });
}

// Loaded on first use: importing the Statsig server SDK loads a native addon,
// and the app shell reads only boolean app flags, which never touch it.
type StatsigModule = typeof import('./statsig');
const loadStatsig = (): Promise<StatsigModule> => import('./statsig');

export async function checkGateForUser(
  ...args: Parameters<StatsigModule['checkGateForUser']>
) {
  return (await loadStatsig()).checkGateForUser(...args);
}

export async function checkGatesForUser(
  ...args: Parameters<StatsigModule['checkGatesForUser']>
) {
  return (await loadStatsig()).checkGatesForUser(...args);
}

export async function getExperiment(
  ...args: Parameters<StatsigModule['getExperiment']>
) {
  return (await loadStatsig()).getExperiment(...args);
}

export async function shutdownStatsig(): Promise<void> {
  return (await loadStatsig()).shutdownStatsig();
}
