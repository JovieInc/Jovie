import { describe, expect, it } from 'vitest';
import type { WhatsNewEntry } from '@/lib/whats-new';
import { resolveSidebarWhatsNewCard } from './sidebar-whats-new-card';

const baseEntry = (overrides: Partial<WhatsNewEntry> = {}): WhatsNewEntry => ({
  id: '26.6.61',
  title: 'Faster release pages',
  date: '2026-12-01',
  summary: 'Faster release pages',
  url: 'https://jov.ie/changelog/26.6.61',
  highlights: [],
  dogfood: [],
  ...overrides,
});

describe('resolveSidebarWhatsNewCard', () => {
  it('uses plain when only title and duplicate summary exist', () => {
    expect(resolveSidebarWhatsNewCard(baseEntry())).toEqual({
      kind: 'plain',
      title: 'Faster release pages',
      summary: undefined,
    });
  });

  it('includes distinct summary on plain variant', () => {
    expect(
      resolveSidebarWhatsNewCard(
        baseEntry({ summary: 'Load times dropped on large catalogs.' })
      )
    ).toEqual({
      kind: 'plain',
      title: 'Faster release pages',
      summary: 'Load times dropped on large catalogs.',
    });
  });

  it('uses features when two or more highlights exist and no brag stats', () => {
    expect(
      resolveSidebarWhatsNewCard(
        baseEntry({
          highlights: ['Smart links refresh', 'Tasks sync faster', 'Extra row'],
        })
      )
    ).toEqual({
      kind: 'features',
      title: 'Faster release pages',
      rows: ['Smart links refresh', 'Tasks sync faster', 'Extra row'],
    });
  });

  it('prefers stat when publishable brag stats are present', () => {
    expect(
      resolveSidebarWhatsNewCard(
        baseEntry({
          highlights: ['One', 'Two'],
          bragStats: [
            { id: 'profile_ttfb_ms', label: 'Profile load', value: '3×' },
            { id: 'accounts_total', label: 'Artists', value: '20k+' },
          ],
        })
      )
    ).toEqual({
      kind: 'stat',
      title: 'Faster release pages',
      focal: { id: 'profile_ttfb_ms', label: 'Profile load', value: '3×' },
      secondary: { id: 'accounts_total', label: 'Artists', value: '20k+' },
    });
  });

  it('ignores empty brag stat rows', () => {
    expect(
      resolveSidebarWhatsNewCard(
        baseEntry({
          bragStats: [{ id: 'x', label: ' ', value: '' }],
          highlights: ['Alpha', 'Beta'],
        })
      ).kind
    ).toBe('features');
  });
});
