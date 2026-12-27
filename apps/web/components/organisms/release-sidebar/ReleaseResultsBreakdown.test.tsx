import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseResultsBreakdown } from './ReleaseResultsBreakdown';

it('shows the complete launch window and ranks music apps without exposing the demo time zone', () => {
  render(
    <ReleaseResultsBreakdown
      release={{ providers: [] }}
      report={{
        throughDay: 7,
        complete: true,
        timeZone: 'Europe/Stockholm',
        taps: [
          { provider: 'tidal', taps: 1 },
          { provider: 'spotify', taps: 412 },
        ],
      }}
      showTimeZone={false}
    />
  );
  expect(screen.getByText('Launch through day 7')).toBeVisible();
  expect(screen.queryByText(/Stockholm/)).toBeNull();
  expect(screen.getAllByRole('term').map(term => term.textContent)).toEqual([
    'Spotify',
    'Tidal',
  ]);
  expect(screen.getByText('1 tap')).toBeVisible();
  expect(screen.getByText('412 taps')).toBeVisible();
});

it.each(['empty', 'long', 'rtl', 'pricing'])(
  'keeps the %s report accessible',
  async state => {
    const { container } = render(
      <div dir={state === 'rtl' ? 'rtl' : 'ltr'}>
        <ReleaseResultsBreakdown
          release={{ providers: [] }}
          report={{
            throughDay: 7,
            complete: true,
            timeZone: 'America/Argentina/Buenos_Aires',
            taps:
              state === 'empty'
                ? []
                : [{ provider: 'youtube_music', taps: 123456789 }],
          }}
          showTimeZone={state !== 'pricing'}
        />
      </div>
    );
    await expectNoA11yViolations(container);
  }
);
