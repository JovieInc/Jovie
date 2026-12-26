/**
 * Sidebar dock What's New card variant — pure projection from feed data.
 * JOV-16956: rich variants bounded to the left rail; numbers only via bragStats.
 */

import type { WhatsNewEntry } from '@/lib/whats-new';

export type SidebarWhatsNewBragStat = {
  readonly id: string;
  readonly label: string;
  readonly value: string;
};

export type SidebarWhatsNewPlainVariant = {
  readonly kind: 'plain';
  readonly title: string;
  readonly summary?: string;
};

export type SidebarWhatsNewFeaturesVariant = {
  readonly kind: 'features';
  readonly title: string;
  readonly rows: readonly string[];
};

export type SidebarWhatsNewStatVariant = {
  readonly kind: 'stat';
  readonly title: string;
  readonly focal: SidebarWhatsNewBragStat;
  readonly secondary?: SidebarWhatsNewBragStat;
};

export type SidebarWhatsNewCardVariant =
  | SidebarWhatsNewPlainVariant
  | SidebarWhatsNewFeaturesVariant
  | SidebarWhatsNewStatVariant;

const MAX_FEATURE_ROWS = 3;
const MAX_BRAG_STATS = 3;

function trimSummary(entry: WhatsNewEntry): string | undefined {
  const summary = entry.summary.trim();
  const title = entry.title.trim();
  if (!summary || summary === title) return undefined;
  return summary;
}

function featureRows(entry: WhatsNewEntry): readonly string[] {
  return entry.highlights
    .map(text => text.trim())
    .filter(Boolean)
    .slice(0, MAX_FEATURE_ROWS);
}

function publishableBragStats(
  entry: WhatsNewEntry & {
    readonly bragStats?: readonly SidebarWhatsNewBragStat[];
  }
): readonly SidebarWhatsNewBragStat[] {
  const stats = entry.bragStats ?? [];
  return stats
    .filter(
      stat =>
        stat.id.trim().length > 0 &&
        stat.label.trim().length > 0 &&
        stat.value.trim().length > 0
    )
    .slice(0, MAX_BRAG_STATS);
}

/** Choose the richest variant the entry's real data supports. */
export function resolveSidebarWhatsNewCard(
  entry: WhatsNewEntry
): SidebarWhatsNewCardVariant {
  const title = entry.title.trim();
  const brag = publishableBragStats(entry);
  if (brag.length > 0) {
    const [focal, secondary] = brag;
    return {
      kind: 'stat',
      title,
      focal,
      secondary: secondary?.id !== focal.id ? secondary : undefined,
    };
  }

  const rows = featureRows(entry);
  if (rows.length >= 2) {
    return { kind: 'features', title, rows };
  }

  return { kind: 'plain', title, summary: trimSummary(entry) };
}

/** Prefer a short, complete deck. A publication date fits when the lead is a paragraph. */
export function sidebarWhatsNewDeck(entry: WhatsNewEntry): string | undefined {
  const summary = trimSummary(entry);
  if (summary && summary.length <= 26) return summary;
  const date = new Date(entry.date + 'T00:00:00Z');
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
}
