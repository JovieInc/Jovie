import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  MarketingGridBand,
  MarketingGridCell,
  MarketingOpticalGrid,
} from './MarketingOpticalGrid';

describe('MarketingOpticalGrid', () => {
  it('keeps the overlay and band in the canonical content box', () => {
    const { container } = render(
      <MarketingOpticalGrid overlay>
        <MarketingGridBand>
          <MarketingGridCell id='lead' desktop={[1, 8]}>
            <h1>Grid heading</h1>
          </MarketingGridCell>
        </MarketingGridBand>
      </MarketingOpticalGrid>
    );
    const grid = container.querySelector(
      '.public-container > [data-marketing-grid]'
    );
    const overlay = grid?.querySelector(
      ':scope > [data-marketing-grid-overlay]'
    );
    const band = grid?.querySelector(':scope > [data-marketing-grid-band]');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
    expect(
      overlay?.querySelectorAll('[data-marketing-grid-column]')
    ).toHaveLength(12);
    expect(overlay?.querySelectorAll('span:nth-child(n + 5)')).toHaveLength(8);
    expect(
      band?.querySelector('[data-marketing-grid-cell="lead"]')
    ).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Grid heading' })
    );
  });

  it('does not add debug markup by default', () => {
    const { container } = render(
      <MarketingOpticalGrid>
        <p>Public content</p>
      </MarketingOpticalGrid>
    );
    expect(container.querySelector('[data-marketing-grid-overlay]')).toBeNull();
  });

  it('ships the audit overlay inert and hides desktop-only columns in CSS', () => {
    const { container } = render(
      <MarketingOpticalGrid overlay='audit'>
        <MarketingGridBand>
          <MarketingGridCell id='lead'>
            <p>Public content</p>
          </MarketingGridCell>
        </MarketingGridBand>
      </MarketingOpticalGrid>
    );
    const overlay = container.querySelector('[data-marketing-grid-overlay]');
    expect(overlay).toHaveAttribute('data-audit-only', 'true');
    const columns = [...(overlay?.children ?? [])];
    expect(columns).toHaveLength(12);
    for (const column of columns) {
      expect(column.hasAttribute('data-desktop-only')).toBe(false);
      expect(column.getAttribute('data-marketing-grid-column')).toBeTruthy();
    }
  });

  it('places a cell only where a desktop range is declared', () => {
    const { container } = render(
      <MarketingOpticalGrid>
        <MarketingGridBand>
          <MarketingGridCell id='ranged' desktop={[1, 7]}>
            <p>Ranged</p>
          </MarketingGridCell>
          <MarketingGridCell id='full'>
            <p>Full</p>
          </MarketingGridCell>
        </MarketingGridBand>
      </MarketingOpticalGrid>
    );
    expect(
      container.querySelector('[data-marketing-grid-cell="ranged"]')
    ).toHaveStyle({ '--marketing-grid-placement': '1 / 7' });
    expect(
      container.querySelector('[data-marketing-grid-cell="full"]')
    ).not.toHaveAttribute('style');
  });
});
