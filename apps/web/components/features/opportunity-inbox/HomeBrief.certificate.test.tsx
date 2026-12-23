import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomeBriefView } from './HomeBrief';
import {
  HOME_WEEK_ANALYTICS,
  HOME_WORK_ITEMS,
  LONG_TITLE_RELEASE_LEAD,
  UPCOMING_RELEASE_LEAD,
} from './home-brief.fixtures';

describe('HomeBrief certificate', () => {
  it('reaches the one primary action by keyboard and stays axe-clean', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <HomeBriefView
        releaseLead={UPCOMING_RELEASE_LEAD}
        workItems={HOME_WORK_ITEMS}
        analytics={HOME_WEEK_ANALYTICS}
      />
    );

    await user.tab();
    expect(
      screen.getByRole('link', { name: 'Open Release Plan' })
    ).toHaveFocus();
    await expectNoA11yViolations(container);
  });

  it('keeps long names inside the column in a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <HomeBriefView
          releaseLead={LONG_TITLE_RELEASE_LEAD}
          workItems={HOME_WORK_ITEMS}
        />
      </div>
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('truncate');
    await expectNoA11yViolations(container);
  });
});
