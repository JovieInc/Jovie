'use client';

import { Badge, Button, Input, PlainButton } from '@jovie/ui';
import { ExternalLink, Eye, EyeOff } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { PlatformHealth } from '@/lib/queries';

type TestPlatform = 'facebook' | 'google' | 'tiktok';

type HealthStatus = 'healthy' | 'degraded' | 'unhealthy' | 'inactive';

function HealthIndicator({ health }: { readonly health?: PlatformHealth }) {
  if (!health) return null;

  const config: Record<
    HealthStatus,
    { dot: string; color: string; label: string }
  > = {
    healthy: { dot: '\u25CF', color: 'text-success-text', label: 'Healthy' },
    degraded: { dot: '\u25CF', color: 'text-warning-text', label: 'Degraded' },
    unhealthy: {
      dot: '\u25CF',
      color: 'text-error',
      label: 'Check Credentials',
    },
    inactive: {
      dot: '\u25CB',
      color: 'text-tertiary-token',
      label: 'No Events',
    },
  };

  const { dot, color, label } = config[health.status];

  return (
    <span
      className={`inline-flex items-center gap-1 text-2xs font-caption ${color}`}
    >
      <span aria-hidden='true'>{dot}</span>
      {label}
    </span>
  );
}

function TestEventButton({
  platform,
  isConfigured,
}: {
  readonly platform: TestPlatform;
  readonly isConfigured: boolean;
}) {
  const [status, setStatus] = useState<
    'idle' | 'loading' | 'success' | 'error'
  >('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleTest = useCallback(async () => {
    setStatus('loading');
    setErrorMessage(null);
    try {
      const response = await fetch('/api/dashboard/pixels/test-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform }),
      });
      const data = await response.json();
      if (data.success) {
        setStatus('success');
      } else {
        setStatus('error');
        setErrorMessage(data.error || 'Unknown error');
      }
    } catch {
      setStatus('error');
      setErrorMessage('Network error');
    }
  }, [platform]);

  if (!isConfigured) return null;

  return (
    <div className='inline-flex items-center gap-2'>
      <Button
        type='button'
        variant='outline'
        size='sm'
        disabled={status === 'loading'}
        onClick={handleTest}
        className='h-7 px-2.5 text-2xs'
      >
        {status === 'loading' ? 'Testing...' : 'Test'}
      </Button>
      {status === 'success' && (
        <span role='status' className='text-2xs font-caption text-success-text'>
          Event received
        </span>
      )}
      {status === 'error' && errorMessage && (
        <span role='alert' className='text-2xs font-caption text-error'>
          {errorMessage}
        </span>
      )}
    </div>
  );
}

interface PlatformSectionProps {
  readonly platform: string;
  readonly platformKey: TestPlatform;
  readonly description: string;
  readonly pixelIdLabel: string;
  readonly pixelIdPlaceholder: string;
  readonly pixelIdName: string;
  readonly pixelIdValue: string;
  readonly tokenLabel: string;
  readonly tokenPlaceholder: string;
  readonly tokenName: string;
  readonly tokenValue: string;
  readonly helpUrl: string;
  readonly helpText: string;
  readonly onPixelIdChange: (value: string) => void;
  readonly onTokenChange: (value: string) => void;
  readonly isConfigured: boolean;
  readonly health?: PlatformHealth;
}

export function PlatformSection({
  platform,
  platformKey,
  description,
  pixelIdLabel,
  pixelIdPlaceholder,
  pixelIdName,
  pixelIdValue,
  tokenLabel,
  tokenPlaceholder,
  tokenName,
  tokenValue,
  helpUrl,
  helpText,
  onPixelIdChange,
  onTokenChange,
  isConfigured,
  health,
}: PlatformSectionProps) {
  const [showToken, setShowToken] = useState(false);
  const headingId = `${platformKey}-pixel-heading`;
  const tokenVisibilityLabel = `${showToken ? 'Hide' : 'Show'} ${platform} ${tokenLabel.toLowerCase()}`;

  return (
    <fieldset
      aria-labelledby={headingId}
      className='min-w-0 space-y-4 border-t border-subtle pt-5'
    >
      <div className='flex flex-col items-start justify-between gap-3 sm:flex-row'>
        <div className='min-w-0'>
          <h4
            id={headingId}
            className='text-balance text-app font-caption text-primary-token'
          >
            {platform}
          </h4>
          <p className='mt-1 text-app text-secondary-token'>{description}</p>
        </div>
        <div className='flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end'>
          <Badge variant='outline' size='sm'>
            {isConfigured ? 'Configured' : 'Not configured'}
          </Badge>
          <HealthIndicator health={health} />
          <TestEventButton platform={platformKey} isConfigured={isConfigured} />
        </div>
      </div>

      <a
        href={helpUrl}
        target='_blank'
        rel='noopener noreferrer'
        className='inline-flex items-center gap-1.5 text-xs font-caption text-secondary-token transition-colors hover:text-primary-token'
      >
        {helpText}
        <ExternalLink className='h-3.5 w-3.5' aria-hidden='true' />
      </a>

      <div className='grid gap-4 sm:grid-cols-2'>
        <div>
          <label
            htmlFor={pixelIdName}
            className='mb-2 block text-2xs font-caption text-secondary-token'
          >
            {pixelIdLabel}
          </label>
          <Input
            type='text'
            id={pixelIdName}
            name={pixelIdName}
            value={pixelIdValue}
            onChange={e => onPixelIdChange(e.target.value)}
            placeholder={pixelIdPlaceholder}
            className='text-app'
          />
        </div>

        <div>
          <label
            htmlFor={tokenName}
            className='mb-2 block text-2xs font-caption text-secondary-token'
          >
            {tokenLabel}
          </label>
          <div className='relative'>
            <Input
              type={showToken ? 'text' : 'password'}
              id={tokenName}
              name={tokenName}
              value={tokenValue}
              onChange={e => onTokenChange(e.target.value)}
              placeholder={tokenPlaceholder}
              className='pr-10 text-app'
            />
            <PlainButton
              type='button'
              onClick={() => setShowToken(!showToken)}
              className='absolute inset-y-0 right-0 flex items-center pr-3 text-tertiary-token transition-colors hover:text-primary-token'
              aria-label={tokenVisibilityLabel}
              aria-pressed={showToken}
              aria-controls={tokenName}
            >
              {showToken ? (
                <EyeOff className='h-4 w-4' />
              ) : (
                <Eye className='h-4 w-4' />
              )}
            </PlainButton>
          </div>
        </div>
      </div>
    </fieldset>
  );
}
