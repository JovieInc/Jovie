import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  APP_ROUTES,
  buildLibraryWorkRoute,
  buildReleaseTasksRoute,
} from '@/constants/routes';
import { HomeBriefView, selectActiveWork, selectWeekRows } from './HomeBrief';
import {
  HOME_WEEK_ANALYTICS,
  HOME_WORK_ITEMS,
  HOME_ZERO_ANALYTICS,
  LATEST_RELEASE_LEAD,
  NO_RELEASE_LEAD,
  UNFINISHED_SETUP,
  UNKNOWN_RELEASE_LEAD,
  UPCOMING_RELEASE_LEAD,
} from './home-brief.fixtures';

describe('HomeBriefView', () => {
  it('leads with the next release, its one step and the only primary action', () => {
    render(
      <HomeBriefView
        releaseLead={UPCOMING_RELEASE_LEAD}
        workItems={HOME_WORK_ITEMS}
        analytics={HOME_WEEK_ANALYTICS}
      />
    );

    const lead = screen.getByTestId('home-brief-release');
    expect(lead).toHaveAttribute('data-release-state', 'upcoming');
    expect(
      within(lead).getByRole('heading', { level: 1, name: 'First Frost' })
    ).toBeInTheDocument();
    expect(within(lead).getByText(/^Next out, /)).toBeInTheDocument();
    expect(
      within(lead).getByText('Next step: Approve the playlist pitch')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open Release Plan' })
    ).toHaveAttribute('href', buildReleaseTasksRoute('release-first-frost'));
  });

  it('lists only active Jovie work, capped at three rows', () => {
    render(
      <HomeBriefView
        releaseLead={UPCOMING_RELEASE_LEAD}
        workItems={HOME_WORK_ITEMS}
      />
    );

    const work = screen.getByTestId('home-brief-work');
    expect(within(work).getAllByRole('listitem')).toHaveLength(3);
    expect(within(work).getByText('Ready for you')).toBeInTheDocument();
    expect(within(work).queryByText('Already done')).not.toBeInTheDocument();
    expect(
      within(work).queryByText('Fourth item hidden by the limit')
    ).not.toBeInTheDocument();
  });

  it('shows measured weekly numbers and leaves the section out when there are none', () => {
    const { rerender } = render(
      <HomeBriefView
        releaseLead={LATEST_RELEASE_LEAD}
        analytics={HOME_WEEK_ANALYTICS}
      />
    );
    const week = screen.getByTestId('home-brief-week');
    expect(within(week).getByText('1,284')).toBeInTheDocument();
    expect(within(week).getByText('New fans')).toBeInTheDocument();

    rerender(
      <HomeBriefView
        releaseLead={LATEST_RELEASE_LEAD}
        analytics={HOME_ZERO_ANALYTICS}
      />
    );
    expect(screen.queryByTestId('home-brief-week')).not.toBeInTheDocument();
    expect(screen.queryByTestId('home-brief-work')).not.toBeInTheDocument();
  });

  it('falls back to the newest release when nothing is scheduled', () => {
    render(<HomeBriefView releaseLead={LATEST_RELEASE_LEAD} />);

    expect(screen.getByTestId('home-brief-release')).toHaveAttribute(
      'data-release-state',
      'latest'
    );
    expect(screen.getByText(/^Latest release, /)).toBeInTheDocument();
    expect(screen.queryByText(/^Next step:/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Release' })).toHaveAttribute(
      'href',
      buildLibraryWorkRoute('release-night-ferry')
    );
  });

  it('gives a new artist their newest release and the first unfinished setup step', () => {
    render(
      <HomeBriefView
        releaseLead={LATEST_RELEASE_LEAD}
        setup={UNFINISHED_SETUP}
      />
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Night Ferry' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
      'Add Your Links',
    ]);
  });

  it('puts the release’s own open step ahead of unfinished setup', () => {
    render(
      <HomeBriefView
        releaseLead={UPCOMING_RELEASE_LEAD}
        setup={UNFINISHED_SETUP}
      />
    );

    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
      'Open Release Plan',
    ]);
  });

  it('gives an artist with no releases one line and one action', () => {
    render(<HomeBriefView releaseLead={NO_RELEASE_LEAD} />);

    expect(screen.getByText('No releases yet.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Add Your First Release' })
    ).toHaveAttribute('href', APP_ROUTES.RELEASES);
  });

  it('never claims there are no releases when the read failed', () => {
    render(
      <HomeBriefView
        releaseLead={UNKNOWN_RELEASE_LEAD}
        workItems={HOME_WORK_ITEMS}
      />
    );

    expect(screen.queryByText('No releases yet.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('home-brief-release')).not.toBeInTheDocument();
    expect(screen.getByTestId('home-brief-work')).toBeInTheDocument();
  });
});

describe('HomeBrief selectors', () => {
  it('drops metrics the response does not carry', () => {
    expect(
      selectWeekRows({
        profile_views: 12,
        top_cities: [],
        top_countries: [],
        top_referrers: [],
      }).map(row => row.label)
    ).toEqual(['Profile views']);
    expect(selectWeekRows(undefined)).toEqual([]);
  });

  it('returns no work rows without data', () => {
    expect(selectActiveWork(undefined)).toEqual([]);
  });
});
