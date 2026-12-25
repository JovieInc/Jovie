import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LinkAnalyticsPanel } from './LinkAnalyticsPanel';

const numberFormatter = new Intl.NumberFormat();

describe('LinkAnalyticsPanel', () => {
  it('renders the shipped analytics panel from a fixed click fixture', () => {
    render(<LinkAnalyticsPanel />);

    const panel = screen.getByTestId('release-smart-link-analytics');
    expect(panel).toBeVisible();
    expect(panel).toHaveAttribute('data-variant', 'flat');
    expect(screen.getByText('Clicks This Week')).toBeVisible();
    expect(
      screen.getByTestId('drawer-analytics-metric-value-week-clicks')
    ).toHaveTextContent(numberFormatter.format(126));
    expect(screen.getByText('Top Source')).toBeVisible();
    expect(
      screen.getByTestId('drawer-analytics-metric-value-top-source')
    ).toHaveTextContent('Spotify');
    expect(
      screen.getByText(`${numberFormatter.format(1842)} clicks all time`)
    ).toBeVisible();
    // The shared demo release (JOV-17951).
    expect(screen.getByTestId('release-smart-link-control')).toHaveTextContent(
      'example/slow-weather'
    );
    expect(screen.queryByText(/fans/i)).toBeNull();
  });
});
