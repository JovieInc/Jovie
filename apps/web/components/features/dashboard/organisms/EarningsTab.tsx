'use client';

// @coverage-via apps/web/tests/unit/app/surface-elevation-guardrails.test.ts

import { Button } from '@jovie/ui';
import {
  Check,
  Copy,
  DollarSign,
  FileCode2,
  FileImage,
  Hash,
  Link2,
  QrCode,
  TrendingUp,
  Users,
} from 'lucide-react';
import Image from 'next/image';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { PageErrorState } from '@/components/features/feedback/PageErrorState';
import { RECOVERY_COPY } from '@/components/features/feedback/recovery-contract';
import { ContentMetricCard } from '@/components/molecules/ContentMetricCard';
import { ContentMetricCardSkeleton } from '@/components/molecules/ContentMetricCardSkeleton';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { DrawerButton } from '@/components/molecules/drawer';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import { TableEmptyState, UnifiedTable } from '@/components/organisms/table';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
import { BASE_URL } from '@/constants/domains';
import { useClipboard } from '@/hooks/useClipboard';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { profileVisitorBlocker } from '@/lib/profile/visitor-link';
import { type TipperRow, useEarningsQuery } from '@/lib/queries';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import { downloadBlob, downloadString } from '@/lib/utils/download';
import { formatAmount } from '@/lib/utils/format-number';
import {
  generateQrCodeDataUrl,
  generateQrCodeSvg,
  qrCodeDataUrlToBlob,
} from '@/lib/utils/qr-code';
import { Money } from '@/lib/workspace-lock/money-visibility';

// =============================================================================
// Constants
// =============================================================================

const QR_DISPLAY_SIZE = 200;
const QR_PRINT_SIZE = 1024;

function formatFetchedAt(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatTipDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const tipperColumnHelper = createColumnHelper<TipperRow>();

/**
 * Tippers on the shared people table: one PersonCell (name with email as its
 * quiet secondary fact) in the compact 40px row, then right-aligned tabular
 * amount and date.
 */
const TIPPER_COLUMNS = [
  tipperColumnHelper.display({
    id: 'tipper',
    header: 'Tipper',
    size: 320,
    minSize: 200,
    cell: ({ row }) => {
      const { tipperName, contactEmail } = row.original;
      return (
        <PersonCell
          name={tipperName ?? 'Anonymous'}
          anonymous={!tipperName}
          secondary={contactEmail ?? undefined}
        />
      );
    },
  }),
  tipperColumnHelper.accessor('amountCents', {
    header: 'Amount',
    size: 100,
    meta: { align: 'right' },
    cell: ({ getValue }) => (
      <span className='font-caption tabular-nums text-primary-token'>
        <Money>{formatAmount(getValue())}</Money>
      </span>
    ),
  }),
  tipperColumnHelper.accessor('createdAt', {
    header: 'Date',
    size: 120,
    meta: { align: 'right' },
    cell: ({ getValue }) => (
      <span className='tabular-nums text-secondary-token'>
        {formatTipDate(getValue())}
      </span>
    ),
  }),
] as ColumnDef<TipperRow, unknown>[];

// =============================================================================
// Sub-components
// =============================================================================

// -----------------------------------------------------------------------------

interface QrPreviewProps {
  readonly dataUrl: string | null;
  readonly isLoading: boolean;
}

const QrPreview = memo(function QrPreview({
  dataUrl,
  isLoading,
}: QrPreviewProps) {
  if (isLoading || !dataUrl) {
    return (
      <div
        className='flex items-center justify-center rounded-lg bg-on-media dark:bg-surface-1'
        style={{ width: QR_DISPLAY_SIZE, height: QR_DISPLAY_SIZE }}
        aria-hidden='true'
      >
        <div className='h-16 w-16 rounded-md bg-surface-2 animate-pulse motion-reduce:animate-none' />
      </div>
    );
  }

  return (
    <Image
      src={dataUrl}
      alt='QR code for tip page'
      width={QR_DISPLAY_SIZE}
      height={QR_DISPLAY_SIZE}
      className='rounded-lg'
      unoptimized
    />
  );
});

// =============================================================================
// Main Component
// =============================================================================

export function EarningsTab() {
  const { selectedProfile } = useDashboardData();
  const notifications = useNotifications();
  const {
    data: earnings,
    isLoading: isEarningsLoading,
    isError: isEarningsError,
    isFetching: isEarningsFetching,
    dataUpdatedAt,
    refetch: refetchEarnings,
  } = useEarningsQuery(Boolean(selectedProfile));
  const retryEarnings = useCallback(() => {
    void refetchEarnings();
  }, [refetchEarnings]);

  const handle =
    selectedProfile?.usernameNormalized ?? selectedProfile?.username ?? '';

  const blocker = profileVisitorBlocker(selectedProfile);
  const canShare = !blocker;
  const tipUrl = useMemo(() => {
    if (!handle || !canShare) return '';
    return `${BASE_URL}/${handle}/pay`;
  }, [handle, canShare]);

  // ── QR generation state ──────────────────────────
  const [displayDataUrl, setDisplayDataUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    if (!tipUrl) {
      setDisplayDataUrl(null);
      return;
    }

    let cancelled = false;
    setIsGenerating(true);

    generateQrCodeDataUrl(tipUrl, QR_DISPLAY_SIZE * 2).then(
      url => {
        if (!cancelled) {
          setDisplayDataUrl(url);
          setIsGenerating(false);
        }
      },
      () => {
        if (!cancelled) {
          setIsGenerating(false);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [tipUrl]);

  // ── Download handlers ────────────────────────────
  const [isDownloadingPng, setIsDownloadingPng] = useState(false);
  const [isDownloadingSvg, setIsDownloadingSvg] = useState(false);

  const handleDownloadPng = useCallback(async () => {
    if (!tipUrl) return;
    setIsDownloadingPng(true);
    try {
      const dataUrl = await generateQrCodeDataUrl(tipUrl, QR_PRINT_SIZE);
      const blob = qrCodeDataUrlToBlob(dataUrl);
      downloadBlob(blob, `jovie-tip-${handle}.png`);
      notifications.success('PNG downloaded');
    } catch {
      notifications.error('Failed to generate PNG');
    } finally {
      setIsDownloadingPng(false);
    }
  }, [tipUrl, handle, notifications]);

  const handleDownloadSvg = useCallback(async () => {
    if (!tipUrl) return;
    setIsDownloadingSvg(true);
    try {
      const svgString = await generateQrCodeSvg(tipUrl, QR_PRINT_SIZE);
      downloadString(svgString, {
        filename: `jovie-tip-${handle}.svg`,
        mimeType: 'image/svg+xml',
      });
      notifications.success('SVG downloaded');
    } catch {
      notifications.error('Failed to generate SVG');
    } finally {
      setIsDownloadingSvg(false);
    }
  }, [tipUrl, handle, notifications]);

  // ── Copy link ────────────────────────────────────
  const { copy, isSuccess: isCopySuccess } = useClipboard({
    onSuccess: () =>
      notifications.success('Tip link copied', { duration: 2000 }),
    onError: () => notifications.error('Failed to copy link'),
  });

  const handleCopyLink = useCallback(() => {
    if (!tipUrl) return;
    copy(tipUrl);
  }, [tipUrl, copy]);

  // ── Empty state ──────────────────────────────────
  if (!handle) {
    return (
      <ContentSurfaceCard>
        <div className='flex flex-col items-center justify-center gap-3 px-6 py-12 text-center'>
          <div
            className='flex h-12 w-12 items-center justify-center rounded-xl bg-surface-0'
            aria-hidden='true'
          >
            <QrCode className='h-6 w-6 text-tertiary-token' />
          </div>
          <h2 className='text-base font-semibold text-primary-token'>
            No Handle Set
          </h2>
          <p className='max-w-sm text-app text-secondary-token'>
            Set up your artist handle in profile settings to generate a QR code
            for your tip page.
          </p>
        </div>
      </ContentSurfaceCard>
    );
  }

  const stats = earnings?.stats;
  const tippers = earnings?.tippers ?? [];
  const earningsFailed = isEarningsError && !earnings;
  const refreshFailed = isEarningsError && Boolean(earnings);

  return (
    <div className='flex flex-col gap-4'>
      {/* ── Earnings Stats ─────────────────────────── */}
      <p className='text-app font-caption tracking-normal text-secondary-token'>
        Revenue
      </p>

      {earningsFailed ? (
        <div data-testid='earnings-error'>
          <PageErrorState
            title='Your earnings didn’t load'
            message='Nothing is lost. Your tips are safe.'
            onRetry={retryEarnings}
            extraContext={{ Context: 'Earnings' }}
          />
        </div>
      ) : (
        <>
          {refreshFailed && (
            <output
              data-testid='earnings-stale'
              className='flex flex-wrap items-center gap-x-2 gap-y-1 text-app text-secondary-token'
            >
              <span>
                {`Couldn’t refresh. Showing figures from ${formatFetchedAt(dataUpdatedAt)}.`}
              </span>
              <Button
                variant='link'
                size='sm'
                onClick={retryEarnings}
                disabled={isEarningsFetching}
              >
                {RECOVERY_COPY.retryLabel}
              </Button>
            </output>
          )}

          {isEarningsLoading ? (
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2'>
              {[1, 2, 3].map(i => (
                <ContentMetricCardSkeleton
                  key={i}
                  layout='icon-chip'
                  density='compact'
                  showSubtitle={false}
                />
              ))}
            </div>
          ) : (
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2'>
              <ContentMetricCard
                layout='icon-chip'
                density='compact'
                label='Total Revenue'
                value={
                  <Money>{formatAmount(stats?.totalRevenueCents ?? 0)}</Money>
                }
                icon={DollarSign}
                tone='success'
              />
              <ContentMetricCard
                layout='icon-chip'
                density='compact'
                label='Tips Received'
                value={String(stats?.totalTips ?? 0)}
                icon={Hash}
                tone='info'
              />
              <ContentMetricCard
                layout='icon-chip'
                density='compact'
                label='Average Tip'
                value={
                  <Money>{formatAmount(stats?.averageTipCents ?? 0)}</Money>
                }
                icon={TrendingUp}
                tone='accent'
              />
            </div>
          )}

          {/* ── Tippers Table ──────────────────────────── */}
          <p className='text-app font-caption tracking-normal text-secondary-token'>
            Recent tippers
          </p>

          <ContentSurfaceCard className='overflow-hidden'>
            {!isEarningsLoading && tippers.length === 0 ? (
              <TableEmptyState
                testId='tippers-empty'
                icon={<Users className='h-5 w-5' />}
                heading='No Tips Yet'
                description='Fans who tip you through your profile show up here.'
              />
            ) : (
              <UnifiedTable
                data={tippers}
                columns={TIPPER_COLUMNS}
                rowMode='compact'
                caption='Tips'
                isLoading={isEarningsLoading}
                getRowId={row => row.id}
                enableVirtualization={false}
              />
            )}
          </ContentSurfaceCard>
        </>
      )}

      {blocker ? (
        <VisitorNotice blocker={blocker} />
      ) : (
        <>
          <p className='text-app font-caption tracking-normal text-secondary-token'>
            QR Code
          </p>

          <ContentSurfaceCard>
            <div className='p-3 sm:p-4'>
              <div className='flex items-center gap-2 mb-4'>
                <div
                  className='flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-subtle bg-surface-1'
                  aria-hidden='true'
                >
                  <QrCode className='h-3.5 w-3.5 text-accent' />
                </div>
                <h2 className='text-balance text-app font-caption text-primary-token'>
                  Tip QR Code
                </h2>
              </div>

              <div className='flex flex-col items-center gap-4 sm:flex-row sm:items-start sm:gap-6'>
                {/* Preview */}
                <div className='shrink-0 rounded-lg bg-on-media dark:bg-surface-1 p-2'>
                  <QrPreview
                    dataUrl={displayDataUrl}
                    isLoading={isGenerating}
                  />
                </div>

                {/* Actions */}
                <div className='flex flex-1 flex-col gap-4'>
                  <div>
                    <p className='text-app font-caption text-primary-token'>
                      Share your tip page
                    </p>
                    <p className='mt-1 text-pretty text-app leading-5 text-secondary-token'>
                      Download this QR code to print on merch, flyers, or
                      display at shows. The high-res version is 1024px for crisp
                      output.
                    </p>
                  </div>

                  {/* Tip URL display */}
                  <div className='flex items-center gap-2 rounded-md border border-subtle bg-surface-0 px-2.5 py-2'>
                    <Link2 className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
                    <span className='min-w-0 flex-1 truncate text-app text-secondary-token'>
                      {tipUrl}
                    </span>
                  </div>

                  {/* Action buttons */}
                  <div className='flex flex-wrap gap-2'>
                    <DrawerButton
                      tone='secondary'
                      size='sm'
                      onClick={handleDownloadPng}
                      disabled={isDownloadingPng}
                    >
                      <FileImage className='h-3.5 w-3.5' />
                      {isDownloadingPng ? 'Generating...' : 'Download PNG'}
                    </DrawerButton>

                    <DrawerButton
                      tone='secondary'
                      size='sm'
                      onClick={handleDownloadSvg}
                      disabled={isDownloadingSvg}
                    >
                      <FileCode2 className='h-3.5 w-3.5' />
                      {isDownloadingSvg ? 'Generating...' : 'Download SVG'}
                    </DrawerButton>

                    <DrawerButton
                      tone='ghost'
                      size='sm'
                      onClick={handleCopyLink}
                    >
                      {isCopySuccess ? (
                        <Check className='h-3.5 w-3.5 text-success' />
                      ) : (
                        <Copy className='h-3.5 w-3.5' />
                      )}
                      {isCopySuccess ? 'Copied' : 'Copy tip link'}
                    </DrawerButton>
                  </div>
                </div>
              </div>
            </div>
          </ContentSurfaceCard>
        </>
      )}
    </div>
  );
}

export default EarningsTab;
