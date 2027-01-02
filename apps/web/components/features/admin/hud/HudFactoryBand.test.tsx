import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  FACTORY_NOW,
  factoryCaptains,
  factoryReadings,
  factoryShipping,
  minutesBefore,
} from '@/tests/fixtures/hud-factory-band';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  HudFactoryBandView,
  type HudFactoryBandViewProps,
} from './HudFactoryBand';

function band(overrides: Partial<HudFactoryBandViewProps> = {}) {
  return render(
    <HudFactoryBandView
      readings={factoryReadings}
      shipping={factoryShipping()}
      accessMode='admin'
      now={FACTORY_NOW}
      {...overrides}
    />
  );
}

const headline = () => screen.getByTestId('hud-factory-headline');
const watchdog = () => screen.getByTestId('hud-factory-github-watchdog');

describe('HudFactoryBand', () => {
  it('shows all six parts of a moving factory, axe-clean', async () => {
    const { container } = band();
    expect(headline()).toHaveTextContent('Moving');
    const rows = screen.getAllByTestId('hud-factory-captain');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('Meadow');
    expect(rows[0]).toHaveTextContent('Blocked: The sample plan ran out');
    expect(screen.getByTestId('hud-factory-design')).toHaveTextContent(
      '14 of 40 design tasks done in Linear'
    );
    expect(screen.getByTestId('hud-factory-waiting')).toHaveTextContent(
      'Pick the sample cover colour'
    );
    expect(screen.getAllByTestId('hud-factory-merge')).toHaveLength(3);
    expect(screen.getByTestId('hud-factory-plans')).toHaveTextContent(
      '62% left'
    );
    await expectNoA11yViolations(container);
  });

  it.each([
    ['missing', { state: 'missing', lastReadAt: null }, 'has not posted'],
    [
      'unreadable',
      { state: 'unreadable', lastReadAt: minutesBefore(70) },
      'could not be understood',
    ],
    [
      'older than 90 minutes',
      { ...factoryCaptains, readAt: minutesBefore(91) },
      'more than 90 minutes old',
    ],
  ] as const)(
    'is red with no captains listed when the reading is %s',
    (_, captains, reason) => {
      band({ readings: { ...factoryReadings, captains } });
      expect(headline()).toHaveTextContent('No fresh reading');
      expect(headline()).not.toHaveTextContent('Moving');
      expect(
        screen.getByTestId('hud-factory-captains-missing')
      ).toHaveTextContent(reason);
      expect(screen.queryByTestId('hud-factory-captain')).toBeNull();
      expect(watchdog()).toHaveTextContent('Not running');
    }
  );

  it('shows the GitHub watchdog as running only when it wrote a fresh reading', () => {
    const { unmount } = band();
    expect(watchdog()).toHaveTextContent('Not running');
    unmount();
    band({
      readings: {
        ...factoryReadings,
        captains: { ...factoryCaptains, writer: 'github-workflow' },
      },
    });
    expect(watchdog()).toHaveTextContent('GitHub watchdog: Running');
  });

  it('survives a payload without factory readings, axe-clean', async () => {
    const { container } = band({ readings: undefined });
    expect(headline()).toHaveTextContent('No fresh reading');
    expect(screen.getByText('Plans could not be read.')).toBeInTheDocument();
    expect(
      screen.getByText('Linear has not answered yet.')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('tells no plans apart from a failed plan read', () => {
    const { unmount } = band({ readings: { ...factoryReadings, plans: [] } });
    expect(screen.getByText('No plans reported.')).toBeInTheDocument();
    unmount();
    band({ readings: { ...factoryReadings, plans: null } });
    expect(screen.getByText('Plans could not be read.')).toBeInTheDocument();
  });

  it('marks old Linear readings stale', () => {
    band({ readings: { ...factoryReadings, linearReadAt: minutesBefore(11) } });
    expect(
      within(screen.getByTestId('hud-factory-design')).getByText(/Stale, read/)
    ).toBeInTheDocument();
  });

  it('keeps titles and messages off the kiosk link', () => {
    band({ accessMode: 'kiosk' });
    const text = screen.getByTestId('hud-factory-band').textContent ?? '';
    expect(text).not.toContain('Blocked:');
    expect(text).not.toContain('Tidy the sample settings page');
    expect(text).not.toContain('Sample change');
    expect(screen.queryByRole('link', { name: 'Open Inbox' })).toBeNull();
  });
});
