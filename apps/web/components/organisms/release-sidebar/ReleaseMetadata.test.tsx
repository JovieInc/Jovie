import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReleaseMetadata } from './ReleaseMetadata';
import type { Release } from './types';

const release = {
  profileId: 'p1',
  id: 'r1',
  title: 'Midnight Echo',
  slug: 'midnight-echo',
  smartLinkPath: '/midnight-echo',
  status: 'released',
  providers: [],
  releaseType: 'single',
  isExplicit: false,
  totalTracks: 1,
  canvasStatus: 'not_set',
} as unknown as Release;

function renderMetadata(overrides: Partial<Release>, isEditable = false) {
  return render(
    <TooltipProvider>
      <ReleaseMetadata
        release={{ ...release, ...overrides }}
        isEditable={isEditable}
        variant='flat'
        onSaveMetadata={isEditable ? async () => undefined : undefined}
        onSavePrimaryIsrc={isEditable ? async () => undefined : undefined}
      />
    </TooltipProvider>
  );
}

describe('ReleaseMetadata', () => {
  it('labels a scheduled day without claiming it has been released', () => {
    renderMetadata({
      status: 'scheduled',
      releaseDate: '2036-12-01T00:00:00Z',
    });
    expect(screen.getByText('Dec 1, 2036')).toBeInTheDocument();
    expect(screen.queryByText('Released')).toBeNull();
  });

  it('shows verified ISRC, UPC and label values', () => {
    renderMetadata({
      primaryIsrc: 'USRC17607839',
      upc: '123456789012',
      label: 'North Star Records',
      releaseDate: '2025-06-01T00:00:00.000Z',
    });
    expect(screen.getByText('USRC17607839')).toBeInTheDocument();
    expect(screen.getByText('123456789012')).toBeInTheDocument();
    expect(screen.getByText('North Star Records')).toBeInTheDocument();
  });

  it('hides unverified rows when read-only instead of showing placeholders', () => {
    renderMetadata({ primaryIsrc: null, upc: null, label: null });
    for (const name of ['ISRC', 'UPC', 'Label', 'Released']) {
      expect(screen.queryByText(name)).toBeNull();
    }
    expect(document.body.textContent ?? '').not.toContain('Unknown');
  });

  it('keeps the rows editable so a missing value can be added', () => {
    renderMetadata({ primaryIsrc: null, upc: null, label: null }, true);
    expect(screen.getByText('ISRC')).toBeInTheDocument();
    expect(screen.getByText('UPC')).toBeInTheDocument();
    expect(screen.getByText('Label')).toBeInTheDocument();
  });
});
