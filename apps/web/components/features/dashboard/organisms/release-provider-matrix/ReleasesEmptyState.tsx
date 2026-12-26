'use client';

// @coverage-via apps/web/tests/components/release-provider-matrix/ReleasesEmptyState.test.tsx

import { Layers } from 'lucide-react';
import { ReleaseCovers } from '@/components/molecules/ReleaseCovers';
import {
  TableEmptyState,
  type TableEmptyStateProps,
} from '@/components/organisms/table';
import { RELEASE_IMPORT } from '@/lib/creator/segment-registry';
import type { AggregateEnrichmentStatus } from '@/lib/dsp-enrichment/enrichment-status';

interface ReleasesEmptyStateProps {
  readonly onConnectSpotify: () => void;
  readonly enrichmentStatus?: AggregateEnrichmentStatus;
  readonly onRetryEnrichment?: () => void;
}

export function ReleasesEmptyState({
  onConnectSpotify,
  enrichmentStatus,
  onRetryEnrichment,
}: ReleasesEmptyStateProps) {
  const retryAction: TableEmptyStateProps['action'] = onRetryEnrichment
    ? { label: 'Try Again', onClick: onRetryEnrichment }
    : undefined;

  // During enrichment: show progress message
  if (enrichmentStatus === 'enriching') {
    return (
      <TableEmptyState
        heading='Finding your music'
        description='We are discovering your releases across streaming platforms. This usually takes a few seconds.'
        testId='releases-empty-state-enriching'
      />
    );
  }

  // After partial enrichment: some worked, some didn't
  if (enrichmentStatus === 'partial') {
    return (
      <TableEmptyState
        icon={<Layers className='h-5 w-5' aria-hidden='true' />}
        heading='Some music found'
        description='Some streaming links were not found. Add them manually or try again.'
        action={retryAction}
        testId='releases-empty-state-partial'
      />
    );
  }

  // After failure: enrichment completely failed
  if (enrichmentStatus === 'failed') {
    return (
      <TableEmptyState
        heading='Music search failed'
        description='Something went wrong while searching streaming platforms. Try again or add releases manually.'
        variant='error'
        action={retryAction}
        testId='releases-empty-state-failed'
      />
    );
  }

  // Default: no Spotify connected
  return (
    <TableEmptyState
      icon={<ReleaseCovers />}
      heading={RELEASE_IMPORT.text}
      description={RELEASE_IMPORT.description}
      action={{ label: RELEASE_IMPORT.action, onClick: onConnectSpotify }}
      testId='releases-empty-state-disconnected'
    />
  );
}
