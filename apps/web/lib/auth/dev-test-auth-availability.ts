import {
  isTestAuthBypassEnabled,
  isTrustedTestBypassHostname,
} from '@/lib/auth/test-mode';
import {
  DEVELOPMENT_ONLY_ERROR,
  isExplicitDevelopmentEnvironment,
  isLocalDevelopmentAutomationHostname,
} from '@/lib/security/development-only';

interface DevTestAuthAvailability {
  readonly enabled: boolean;
  readonly trustedHost: boolean;
  readonly reason: string | null;
}

export function getDevTestAuthAvailability(
  hostname: string | null
): DevTestAuthAvailability {
  if (!isExplicitDevelopmentEnvironment()) {
    const loopbackAutomationEnabled =
      isTestAuthBypassEnabled() &&
      isLocalDevelopmentAutomationHostname(hostname) &&
      process.env.VERCEL_ENV !== 'production' &&
      process.env.VERCEL_ENV !== 'preview';

    if (loopbackAutomationEnabled) {
      return {
        enabled: true,
        trustedHost: true,
        reason: null,
      };
    }

    return {
      enabled: false,
      trustedHost: false,
      reason: DEVELOPMENT_ONLY_ERROR,
    };
  }

  const enabled = isTestAuthBypassEnabled();
  const trustedHost = isTrustedTestBypassHostname(hostname);

  if (!enabled) {
    return {
      enabled: false,
      trustedHost,
      reason: 'E2E_USE_TEST_AUTH_BYPASS is not enabled',
    };
  }

  if (!trustedHost) {
    return {
      enabled: true,
      trustedHost: false,
      reason: 'Only available on loopback and private dev hosts',
    };
  }

  return {
    enabled: true,
    trustedHost: true,
    reason: null,
  };
}
