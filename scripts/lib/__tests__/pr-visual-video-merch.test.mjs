import { expect, it } from 'vitest';
import { captureTargets } from '../../../.github/scripts/pr-visual-capture-browser.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { colocatedStoryRoute } from '../../../.github/scripts/pr-visual-colocated-story.mjs';

const library = 'apps/web/app/app/(shell)/library';
const story = 'apps/web/.storybook/stories/VideoMerch.stories.tsx';

it.each([`${library}/YouTubeAssetDrawerPanels.tsx`, story])(
  'captures the open merch catalog and Work for %s',
  file => {
    const route = colocatedStoryRoute(story);
    expect(route).toBe(
      '/iframe.html?id=app-library-video-merch--open-catalog&viewMode=story'
    );
    const plan = routeChangedFiles([file]);
    expect(plan.routes).toEqual([route, '/renders/surfaces/library-work']);
    expect(plan.review_status).toBe('advisory');
    const { targets } = captureTargets(
      plan.routes,
      [],
      {
        desktop: { width: 1470, height: 900 },
        mobile: { width: 390, height: 844 },
      },
      null,
      false
    );
    expect(
      targets
        .filter(target => target.route === route)
        .map(target => target.viewportName)
    ).toEqual(['desktop', 'mobile']);
  }
);

it('still requires evidence for the separate video link panel', () => {
  const file = `${library}/YouTubeLinkPanel.tsx`;
  expect(routeChangedFiles([file]).missingCoverage).toContainEqual({
    file,
    reason: 'missing-state-producer',
    requiredState: 'work-youtube-video-inspector',
  });
});
