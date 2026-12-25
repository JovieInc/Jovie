'use client';

// @coverage-via apps/web/tests/unit/user-button/UsageMenuItem.test.tsx
import {
  Button,
  INSET_PANEL_ICON_COLUMN,
  INSET_PANEL_LABEL,
  INSET_PANEL_ROW_INTERACTIVE,
  INSET_PANEL_ROW_LAYOUT,
  INSET_PANEL_TRAILING,
} from '@jovie/ui';
import { ChevronDown, ChevronRight, ExternalLink, Gauge } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { UsageMeter } from '@/components/molecules/UsageMeter';
import { APP_ROUTES } from '@/constants/routes';
import { getChatUsageCopy } from '@/lib/chat-usage/copy';
import {
  formatUsageResetLabel,
  getWeeklyUsageModel,
} from '@/lib/chat-usage/metrics';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { env } from '@/lib/env-client';
import { useChatUsageQuery } from '@/lib/queries';
import type { ChatUsageData } from '@/lib/queries/useChatUsageQuery';
import { cn } from '@/lib/utils';
import { ACCOUNT_LOADING_FILL } from './account-loading-fill';

interface UsageMenuItemProps {
  readonly role?: 'menuitem';
  readonly usageStatsUrl: string;
  readonly onUpgrade?: () => void;
  readonly upgradeLabel?: string;
  readonly isUpgradeLoading?: boolean;
}

export function UsageMenuItem({
  role,
  usageStatsUrl,
  onUpgrade,
  upgradeLabel = `Upgrade to ${PRO_PLAN_DISPLAY_NAME}`,
  isUpgradeLoading = false,
}: UsageMenuItemProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const chatUsage = useChatUsageQuery({
    enabled: !env.IS_E2E,
  });
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [failedSnapshot, setFailedSnapshot] = useState<ChatUsageData>();
  const retryInFlight = useRef(false);
  const focusAfterRetry = useRef(false);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!focusAfterRetry.current || retrying) return;
    focusAfterRetry.current = false;
    if (
      chatUsage.data &&
      !chatUsage.error &&
      !chatUsage.data._stale &&
      getWeeklyUsageModel(chatUsage.data)
    ) {
      toggleRef.current?.focus({ preventScroll: true });
    }
  }, [chatUsage.data, chatUsage.error, retrying]);

  async function retry() {
    if (retryInFlight.current || chatUsage.isFetching) return;
    retryInFlight.current = true;
    focusAfterRetry.current = false;
    setFailedSnapshot(chatUsage.data);
    setRetryFailed(false);
    setRetrying(true);
    try {
      const result = await chatUsage.refetch();
      const verified =
        result.data &&
        !result.error &&
        !result.data._stale &&
        getWeeklyUsageModel(result.data);
      setRetryFailed(!verified);
      focusAfterRetry.current = Boolean(
        verified && document.activeElement === retryButtonRef.current
      );
    } catch {
      setRetryFailed(true);
    } finally {
      retryInFlight.current = false;
      setRetrying(false);
    }
  }

  const weeklyModel = chatUsage.data
    ? getWeeklyUsageModel(chatUsage.data)
    : null;
  const copy = chatUsage.data ? getChatUsageCopy(chatUsage.data) : null;
  const isLoading = chatUsage.isLoading && !chatUsage.data && !retrying;
  const isStale =
    chatUsage.data?._stale === true ||
    Boolean(chatUsage.error) ||
    (retryFailed && failedSnapshot === chatUsage.data) ||
    retrying;
  const showUpgradeNudge =
    !isStale &&
    Boolean(weeklyModel) &&
    (copy?.state === 'near_limit' || copy?.state === 'exhausted');
  const hasAnyData = Boolean(chatUsage.data);
  const collapsedUsageLabel =
    weeklyModel === null
      ? '—'
      : `${weeklyModel.remainingPercent}%${isStale ? ' (cached)' : ''}`;
  const syncLabel = retrying
    ? 'Checking latest usage…'
    : isStale
      ? 'Usage may be out of date'
      : '';
  const unavailableUsageLabel = isLoading
    ? 'Loading usage…'
    : 'Usage details are unavailable right now.';
  const upgradeButtonLabel = isUpgradeLoading ? 'Opening…' : upgradeLabel;
  let upgradeAction: ReactNode = null;

  if (showUpgradeNudge && copy) {
    if (chatUsage.data?.plan === 'free' && onUpgrade) {
      upgradeAction = (
        <Button
          type='button'
          variant='secondary'
          size='sm'
          className='h-7 w-full justify-center text-2xs'
          onClick={onUpgrade}
          disabled={isUpgradeLoading}
        >
          {upgradeButtonLabel}
        </Button>
      );
    } else {
      upgradeAction = (
        <Button
          asChild
          variant='secondary'
          size='sm'
          className='h-7 w-full justify-center text-2xs'
        >
          <Link href={APP_ROUTES.PRICING}>{copy.ctaLabel}</Link>
        </Button>
      );
    }
  }

  const toggleExpanded = () => {
    setExpanded(current => !current);
  };

  return (
    <div data-testid='usage-menu-item'>
      <Button
        type='button'
        variant='ghost'
        role={role}
        ref={toggleRef}
        onClick={toggleExpanded}
        aria-expanded={expanded}
        aria-controls={detailsId}
        className={cn(
          INSET_PANEL_ROW_LAYOUT,
          INSET_PANEL_ROW_INTERACTIVE,
          // Button wraps its children in an inline content span. Flatten it
          // so the icon, label and value are the row's own flex items: the
          // icon lands in the shared column and the value right-aligns.
          'min-h-8 w-full justify-start text-left font-normal [&>span]:contents'
        )}
      >
        <span className={INSET_PANEL_ICON_COLUMN}>
          <Gauge className='h-4 w-4' aria-hidden />
        </span>
        <span className={INSET_PANEL_LABEL}>Usage Remaining</span>
        <span data-testid='usage-menu-value' className={INSET_PANEL_TRAILING}>
          {isLoading ? (
            <span
              className={cn(
                'inline-block h-3 w-8 animate-pulse rounded motion-reduce:animate-none',
                ACCOUNT_LOADING_FILL
              )}
              aria-hidden
            />
          ) : (
            collapsedUsageLabel
          )}
          {expanded ? (
            <ChevronDown className='h-4 w-4' aria-hidden />
          ) : (
            <ChevronRight className='h-4 w-4 rtl:rotate-180' aria-hidden />
          )}
        </span>
      </Button>

      {expanded ? (
        <div id={detailsId} className='pb-2'>
          <div className='flex items-center justify-between px-2.5 pb-1 pt-2 text-2xs text-tertiary-token'>
            <span>{copy?.planLabel ?? 'Plan'} usage</span>
            <span>{syncLabel}</span>
          </div>

          {weeklyModel ? (
            <UsageMeter
              density='compact'
              label={isStale ? 'Last Known Weekly Messages' : 'Weekly Messages'}
              showStatus={!isStale}
              model={weeklyModel}
              resetLabel={formatUsageResetLabel(weeklyModel.resetAt)}
            />
          ) : null}

          {!hasAnyData ? (
            <p className='px-2.5 py-2 text-2xs text-tertiary-token'>
              {unavailableUsageLabel}
            </p>
          ) : null}

          {hasAnyData && !weeklyModel ? (
            <p className='px-2.5 py-1 text-2xs text-tertiary-token'>
              Usage details could not be verified.
            </p>
          ) : null}

          {!isLoading && (isStale || !weeklyModel) && (
            <div className='px-2.5 py-1'>
              <Button
                type='button'
                size='sm'
                variant='secondary'
                ref={retryButtonRef}
                aria-disabled={retrying || chatUsage.isFetching}
                aria-busy={retrying || chatUsage.isFetching}
                onClick={retry}
              >
                {retrying ? 'Retrying…' : 'Retry Usage'}
              </Button>
            </div>
          )}

          {upgradeAction ? (
            <div className='px-2.5 pt-1'>{upgradeAction}</div>
          ) : null}

          <div className='px-2.5 pt-1'>
            <Link
              href={usageStatsUrl}
              className={cn(
                'inline-flex items-center gap-1 text-2xs text-secondary-token transition-colors hover:text-primary-token'
              )}
            >
              Learn More
              <ExternalLink className='h-3 w-3' aria-hidden />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
