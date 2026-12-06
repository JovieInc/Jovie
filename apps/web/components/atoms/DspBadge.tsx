'use client';

import {
  StackableBadgeGroup,
  type StackableBadgeGroupProps,
  type StackableBadgeItem,
} from '@jovie/ui';
import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';

type StackLayoutProps = Pick<
  StackableBadgeGroupProps,
  'maxVisible' | 'density' | 'width' | 'muted' | 'ariaLabel' | 'className'
>;

export interface DspBadgeStackProps extends StackLayoutProps {
  /** Display order. Duplicates collapse to their first occurrence. */
  readonly providers: readonly ProviderKey[];
  /** Providers drawn faded (e.g. not yet live) while keeping their slot. */
  readonly disabledProviders?: readonly ProviderKey[];
}

export interface DspBadgeProps extends Omit<StackLayoutProps, 'maxVisible'> {
  readonly provider: ProviderKey;
  readonly disabled?: boolean;
}

/** Shown name for a DSP; one source with ProviderIcon's brand config. */
export function getDspLabel(provider: ProviderKey): string {
  return PROVIDER_CONFIG[provider]?.label ?? provider;
}

export function toDspBadgeItems(
  providers: readonly ProviderKey[],
  disabledProviders: readonly ProviderKey[] = []
): StackableBadgeItem[] {
  const disabled = new Set(disabledProviders);
  const seen = new Set<ProviderKey>();
  const items: StackableBadgeItem[] = [];
  for (const provider of providers) {
    if (seen.has(provider)) continue;
    seen.add(provider);
    items.push({
      id: provider,
      label: getDspLabel(provider),
      icon: <ProviderIcon provider={provider} className='size-3' />,
      disabled: disabled.has(provider) || undefined,
    });
  }
  return items;
}

/**
 * Canonical DSP chip stack (Tim 2026-12-05). Every place that shows which
 * streaming services something is on uses this: tiny official marks that
 * overlap, the last one named, muted until hover, a hover slide-out for any
 * name and a `+N` list for the rest. Never hand-roll DSP pills, dots or
 * avatar stacks; `scripts/invariants/dsp-chip-ratchet.mjs` fails new ones.
 */
export function DspBadgeStack({
  providers,
  disabledProviders,
  maxVisible = 3,
  width = 'compact',
  ...props
}: DspBadgeStackProps) {
  return (
    <StackableBadgeGroup
      items={toDspBadgeItems(providers, disabledProviders)}
      maxVisible={maxVisible}
      width={width}
      data-dsp-badge-stack=''
      {...props}
    />
  );
}

/** One DSP as the canonical chip: tiny mark plus name, muted until hover. */
export function DspBadge({
  provider,
  disabled,
  width = 'auto',
  ...props
}: DspBadgeProps) {
  return (
    <DspBadgeStack
      providers={[provider]}
      disabledProviders={disabled ? [provider] : undefined}
      maxVisible={1}
      width={width}
      {...props}
    />
  );
}

/** Where a release stands on one DSP. */
export type DspStatus = 'live' | 'pending' | 'error' | 'missing';

/** One DSP with its status, for release and library rows. */
export interface DspStatusEntry {
  /** Provider key; unknown keys keep a neutral dot instead of a logo. */
  readonly id: string;
  readonly label: string;
  readonly status: DspStatus;
}

const STATUS_RANK: Record<DspStatus, number> = {
  live: 0,
  pending: 1,
  error: 1,
  missing: 2,
};

const STATUS_LABEL: Record<DspStatus, string> = {
  live: 'Live',
  pending: 'Pending',
  error: 'Error',
  missing: 'Missing',
};

const STATUS_TONE: Partial<Record<DspStatus, StackableBadgeItem['tone']>> = {
  pending: 'warning',
  error: 'error',
};

function isProviderKey(id: string): id is ProviderKey {
  return Object.hasOwn(PROVIDER_CONFIG, id);
}

/** Live first, then pending and failed, then missing; input order within. */
export function toDspStatusBadgeItems(
  entries: readonly DspStatusEntry[]
): StackableBadgeItem[] {
  const seen = new Set<string>();
  return entries
    .filter(entry => !seen.has(entry.id) && seen.add(entry.id))
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        STATUS_RANK[a.entry.status] - STATUS_RANK[b.entry.status] ||
        a.index - b.index
    )
    .map(({ entry }) => ({
      id: entry.id,
      label: entry.label,
      icon: isProviderKey(entry.id) ? (
        <ProviderIcon provider={entry.id} className='size-3' />
      ) : undefined,
      tone: STATUS_TONE[entry.status],
      description: STATUS_LABEL[entry.status],
      disabled: entry.status === 'missing' || undefined,
    }));
}

export interface DspStatusBadgeStackProps extends StackLayoutProps {
  readonly entries: readonly DspStatusEntry[];
}

/**
 * The canonical DSP stack for rows that know each DSP's status. Missing
 * DSPs keep their slot faded, failed ones take the error tone.
 */
export function DspStatusBadgeStack({
  entries,
  maxVisible = 3,
  width = 'compact',
  ...props
}: DspStatusBadgeStackProps) {
  return (
    <StackableBadgeGroup
      items={toDspStatusBadgeItems(entries)}
      maxVisible={maxVisible}
      width={width}
      data-dsp-badge-stack=''
      {...props}
    />
  );
}
