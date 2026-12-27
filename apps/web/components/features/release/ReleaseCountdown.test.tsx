import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { getCompactCountdownSegments as fromCompact } from './CompactCountdown';
import {
  getCompactCountdownSegments,
  ReleaseCountdown,
} from './ReleaseCountdown';

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
const router = { refresh };

vi.mock('next/navigation', () => ({ useRouter: () => router }));

const NOW = new Date('2031-04-16T16:00:00.000Z');

describe('ReleaseCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    refresh.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows the UTC release day next to the compact count across a month boundary', () => {
    render(
      <ReleaseCountdown
        compact
        releaseDate={new Date('2031-05-01T00:00:00Z')}
      />
    );
    const date = screen.getByText('May 1, 2031');
    expect(date).toBeVisible();
    expect(date).toHaveAttribute('datetime', '2031-05-01');
    expect(screen.getByText('14')).toBeVisible();
    expect(screen.getByText('8')).toBeVisible();
  });

  it('keeps Friday on the label and refreshes at artist midnight between ticks', () => {
    vi.setSystemTime(new Date('2027-01-07T09:59:50Z'));
    render(
      <ReleaseCountdown
        compact
        releaseTimeZone='Pacific/Kiritimati'
        releaseDate={new Date('2027-01-08')}
      />
    );
    expect(screen.getByText('January 8, 2027')).toBeVisible();
    act(() => vi.advanceTimersByTime(9999));
    expect(refresh).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps exporting the compact segments from the shared CompactCountdown', () => {
    expect(getCompactCountdownSegments).toBe(fromCompact);
  });

  it('renders a year token for a distant release in compact mode', () => {
    render(
      <ReleaseCountdown
        releaseDate={new Date('2032-04-16T16:00:00.000Z')}
        compact
      />
    );

    expect(screen.getByText('1')).toBeVisible();
    expect(screen.getByText('YR')).toBeVisible();
    expect(screen.queryByText('D')).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('renders compact unit labels with the accessible secondary token', () => {
    render(
      <ReleaseCountdown
        releaseDate={new Date('2032-04-16T16:00:00.000Z')}
        compact
      />
    );

    const label = screen.getByText('YR');
    expect(label).toHaveClass('text-secondary-token');
    expect(label.className).not.toContain('text-white/35');
  });

  it('renders days, hours and minutes with the supplied label', () => {
    render(
      <ReleaseCountdown
        releaseDate={new Date('2031-04-18T19:04:00.000Z')}
        label='Release starts in'
      />
    );

    expect(screen.getByText('Release starts in')).toBeVisible();
    expect(screen.getByText('2')).toBeVisible();
    expect(screen.getByText('Days')).toBeVisible();
    expect(screen.getByText('3')).toBeVisible();
    expect(screen.getByText('Hrs')).toBeVisible();
    expect(screen.getByText('4')).toBeVisible();
    expect(screen.getByText('Min')).toBeVisible();
  });

  it('updates the countdown and refreshes once when the release arrives', () => {
    const { container } = render(
      <ReleaseCountdown
        releaseDate={new Date(NOW.getTime() + 120_000)}
        compact
      />
    );
    expect(screen.getByText('2')).toBeVisible();

    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByText('1')).toBeVisible();
    expect(refresh).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(60_000));
    expect(container).toBeEmptyDOMElement();
    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(120_000));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([new Date(NOW.getTime() - 1), new Date(Number.NaN)])(
    'hides an expired or invalid release date and refreshes once (%s)',
    releaseDate => {
      const { container } = render(
        <ReleaseCountdown releaseDate={releaseDate} />
      );
      expect(container).toBeEmptyDOMElement();
      expect(refresh).toHaveBeenCalledTimes(1);
    }
  );

  it('clears its update timer on unmount', () => {
    const { unmount } = render(
      <ReleaseCountdown releaseDate={new Date(NOW.getTime() + 120_000)} />
    );
    unmount();
    act(() => vi.advanceTimersByTime(180_000));
    expect(refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('colors compact unit labels with a token that clears 4.5:1 on the card', () => {
    render(
      <ReleaseCountdown
        releaseDate={new Date('2031-04-18T19:04:00.000Z')}
        compact
      />
    );

    // text-white/35 computed to #666668 on the dark card (#131417) at
    // ~3.2:1 and failed the /product/pre-save axe color-contrast capture;
    // text-secondary-token clears 4.5:1 on the surface token in both modes.
    const unitLabel = screen.getByText('H');
    expect(unitLabel).toHaveClass('text-secondary-token');
    expect(unitLabel.className).not.toMatch(/text-white\/\d+/u);
  });

  it('colors the non-compact labels and units with the same token', () => {
    render(
      <ReleaseCountdown releaseDate={new Date('2031-04-18T19:04:00.000Z')} />
    );

    expect(screen.getByText('Launches in')).toHaveClass('text-secondary-token');
    for (const unit of ['Days', 'Hrs', 'Min']) {
      const label = screen.getByText(unit);
      expect(label).toHaveClass('text-secondary-token');
      expect(label.className).not.toMatch(/text-white\/\d+/u);
    }
  });
});

describe('ReleaseCountdown states (axe)', () => {
  const inMs = (ms: number) => new Date(Date.now() + ms + 30_000);
  afterEach(cleanup);

  it('renders nothing once the release has arrived (empty)', async () => {
    const { container } = render(
      <ReleaseCountdown releaseDate={new Date(Date.now() - 60_000)} />
    );
    expect(container).toBeEmptyDOMElement();
    await expectNoA11yViolations(container);
  });

  it('drops the days column under a day (partial)', async () => {
    const { container } = render(
      <ReleaseCountdown releaseDate={inMs((3 * 60 + 5) * 60_000)} />
    );
    expect(screen.queryByText(/^days?$/i)).toBeNull();
    expect(screen.getByText('3')).toBeVisible();
    expect(screen.getByText('Hrs')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('renders a long custom label and the compact row without axe violations', async () => {
    const label = 'Premieres worldwide on every streaming service in';
    const { container } = render(
      <>
        <ReleaseCountdown releaseDate={inMs(12 * 86_400_000)} label={label} />
        <ReleaseCountdown releaseDate={inMs(12 * 86_400_000)} compact />
      </>
    );
    expect(screen.getByText(label)).toBeVisible();
    expect(screen.getByText('D')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('renders in a right-to-left page without axe violations', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ReleaseCountdown
          releaseDate={inMs(2 * 86_400_000)}
          label='يصدر خلال'
        />
      </div>
    );
    expect(screen.getByText('يصدر خلال')).toBeVisible();
    await expectNoA11yViolations(container);
  });
});
