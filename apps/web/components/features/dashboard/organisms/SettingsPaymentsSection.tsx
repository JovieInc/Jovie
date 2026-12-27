// @coverage-via apps/web/tests/unit/settings/SettingsPaymentsSection.test.tsx
'use client';

import { Button } from '@jovie/ui';
import { AlertTriangle, CheckCircle2, CreditCard, Unlink } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { SettingsActionRow } from '@/components/molecules/settings/SettingsActionRow';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';

interface StripeConnectStatus {
  connected: boolean;
  onboardingComplete: boolean;
  payoutsEnabled: boolean;
  email: string | null;
  onboardingAvailable?: boolean;
  attention?: 'needs_information' | 'unconfirmed';
}

type StripeConnectErrorCode = 'platform_profile_incomplete' | string;

async function fetchJson(
  url: string,
  options?: RequestInit
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; code?: StripeConnectErrorCode }
> {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) {
    return {
      ok: false,
      error: data.error || 'Request failed',
      code: typeof data.code === 'string' ? data.code : undefined,
    };
  }
  return { ok: true, data };
}

const PLATFORM_PROFILE_UNAVAILABLE_MESSAGE =
  'Payout setup is temporarily unavailable. Please try again later.';

export function SettingsPaymentsSection() {
  const [status, setStatus] = useState<StripeConnectStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<StripeConnectErrorCode | null>(
    null
  );
  const [onboardingUnavailable, setOnboardingUnavailable] = useState(false);

  const isPlatformProfileUnavailable =
    onboardingUnavailable || errorCode === 'platform_profile_incomplete';

  const renderPanel = (children: ReactNode, footer?: ReactNode) => (
    <SettingsPanel>
      {children}
      {footer ? <div className='mt-2 py-2'>{footer}</div> : null}
    </SettingsPanel>
  );

  const renderNotice = (message: string, tone: 'warning' | 'error') => (
    <p
      className={
        tone === 'warning'
          ? 'text-app leading-[18px] text-warning'
          : 'text-app leading-[18px] text-error'
      }
    >
      {message}
    </p>
  );

  const paymentErrorNotice = (message: string | null) => {
    if (!message) return undefined;
    if (isPlatformProfileUnavailable) return renderNotice(message, 'warning');
    return renderNotice(message, 'error');
  };

  // Fetch status on mount
  const fetchStatus = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      setErrorCode(null);
      const result = await fetchJson('/api/stripe-connect/status');
      if (!result.ok) {
        setError(result.error || 'Failed to load payment status');
        setErrorCode(result.code ?? null);
        return;
      }
      const nextStatus = result.data as unknown as StripeConnectStatus;
      setStatus(nextStatus);
      setOnboardingUnavailable(nextStatus.onboardingAvailable === false);
    } catch {
      setError('Failed to load payment status');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Fetch on first render
  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  const handleConnect = async () => {
    if (isPlatformProfileUnavailable) {
      setError(PLATFORM_PROFILE_UNAVAILABLE_MESSAGE);
      setErrorCode('platform_profile_incomplete');
      return;
    }

    setIsActionLoading(true);
    setError(null);
    setErrorCode(null);
    try {
      const result = await fetchJson('/api/stripe-connect/onboard', {
        method: 'POST',
      });
      if (!result.ok) {
        setError(result.error || 'Failed to start onboarding');
        setErrorCode(result.code ?? null);
        if (result.code === 'platform_profile_incomplete') {
          setOnboardingUnavailable(true);
        }
        return;
      }
      if (typeof result.data.url === 'string') {
        globalThis.location.href = result.data.url;
      } else {
        setError('Failed to start onboarding');
      }
    } catch {
      setError('Failed to start Stripe onboarding');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setIsActionLoading(true);
    setError(null);
    setErrorCode(null);
    try {
      const result = await fetchJson('/api/stripe-connect/disconnect', {
        method: 'POST',
      });
      if (!result.ok) {
        setError(result.error || 'Failed to disconnect');
        setErrorCode(result.code ?? null);
        return;
      }
      await fetchStatus();
    } catch {
      setError('Failed to disconnect Stripe');
    } finally {
      setIsActionLoading(false);
    }
  };

  const renderConnectAction = (label: string) => (
    <Button
      onClick={handleConnect}
      loading={isActionLoading || undefined}
      variant='primary'
      size='sm'
      disabled={isPlatformProfileUnavailable || undefined}
    >
      {label}
    </Button>
  );

  if (isLoading) {
    return renderPanel(
      <SettingsActionRow
        icon={<CreditCard className='h-4 w-4' aria-hidden />}
        title='Loading payments'
        description='Checking your Stripe connection and payout status.'
      />
    );
  }

  // Error state
  if (error && !status) {
    return renderPanel(
      <SettingsActionRow
        icon={<AlertTriangle className='h-4 w-4' aria-hidden />}
        title='Unable to load payments'
        description={error}
        action={
          <Button variant='secondary' size='sm' onClick={() => fetchStatus()}>
            Try Again
          </Button>
        }
      />
    );
  }

  // Platform profile incomplete — fail-soft unavailable state
  if (isPlatformProfileUnavailable && !status?.connected) {
    return renderPanel(
      <SettingsActionRow
        icon={<AlertTriangle className='h-4 w-4' aria-hidden />}
        title='Payout setup temporarily unavailable'
        disabled
        description='Stripe payouts open once Jovie finishes platform setup. Your account is safe.'
      />,
      renderNotice(error ?? PLATFORM_PROFILE_UNAVAILABLE_MESSAGE, 'warning')
    );
  }

  // Not connected
  if (!status?.connected) {
    return renderPanel(
      <SettingsActionRow
        icon={<CreditCard className='h-4 w-4' aria-hidden />}
        title='Stripe not connected'
        description='Connect Stripe to receive fan payments directly through Jovie. Stripe handles payment processing, payouts, and tax reporting.'
        action={renderConnectAction('Connect Stripe')}
      />,
      paymentErrorNotice(error)
    );
  }

  // Stripe did not answer, so the last known status may be out of date
  if (status.attention === 'unconfirmed') {
    return renderPanel(
      <SettingsActionRow
        icon={<CreditCard className='h-4 w-4' aria-hidden />}
        title='Checking your Stripe account'
        description="Stripe hasn't sent your latest status yet. Try again in a minute."
        action={
          <Button variant='secondary' size='sm' onClick={() => fetchStatus()}>
            Try Again
          </Button>
        }
      />
    );
  }

  const needsInformation = status.attention === 'needs_information';
  let setupDescription =
    'Your Stripe account is connected, but onboarding is not complete yet. Finish setup to enable payouts.';
  if (needsInformation) {
    setupDescription =
      'Stripe needs a few more details from you before it can turn on payouts.';
  } else if (status.email) {
    setupDescription = `Connected as ${status.email}. Finish onboarding to enable payouts and start receiving payments.`;
  }

  // Connected but onboarding incomplete, or Stripe is waiting on the artist
  if (!status.onboardingComplete || needsInformation) {
    return renderPanel(
      <SettingsActionRow
        icon={<AlertTriangle className='h-4 w-4' aria-hidden />}
        title={
          needsInformation
            ? 'Stripe needs more information'
            : 'Finish Stripe setup'
        }
        description={setupDescription}
        action={
          <div className='flex flex-wrap items-center gap-2'>
            {renderConnectAction('Complete Setup')}
            <Button
              onClick={handleDisconnect}
              loading={isActionLoading || undefined}
              variant='ghost'
              size='sm'
            >
              <Unlink className='mr-1 h-3.5 w-3.5' />
              Disconnect
            </Button>
          </div>
        }
      />,
      paymentErrorNotice(error)
    );
  }

  // Connected and active
  return renderPanel(
    <SettingsActionRow
      icon={<CheckCircle2 className='h-4 w-4' aria-hidden />}
      title='Stripe connected'
      description={(() => {
        const payoutStatus = status.payoutsEnabled
          ? 'Payouts are enabled and you are ready to receive payments.'
          : 'Account connected. Stripe is still reviewing payouts.';
        return status.email
          ? `${payoutStatus} Payout email: ${status.email}.`
          : payoutStatus;
      })()}
      action={
        <Button
          onClick={handleDisconnect}
          loading={isActionLoading || undefined}
          variant='ghost'
          size='sm'
        >
          <Unlink className='mr-1 h-3.5 w-3.5' />
          Disconnect
        </Button>
      }
    />,
    paymentErrorNotice(error)
  );
}
