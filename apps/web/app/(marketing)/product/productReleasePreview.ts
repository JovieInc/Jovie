import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { CONNECTED_COMPONENTS_COPY } from '@/data/connectedComponentsCopy';
import { getMarketingExportImage } from '@/lib/screenshots/registry';

const adaptive = ARTIST_PROFILE_COPY.adaptive;
const [upcomingRelease, releaseDay] = CONNECTED_COMPONENTS_COPY.states;

export const PRODUCT_RELEASE_PREVIEW = {
  ...adaptive,
  headline: CONNECTED_COMPONENTS_COPY.transitionHeadline,
  modes: adaptive.modes.flatMap(mode => {
    const copy =
      mode.id === 'upcoming-release'
        ? upcomingRelease
        : mode.id === 'release-day'
          ? releaseDay
          : null;
    if (!copy) return [];
    const image = getMarketingExportImage(copy.scenarioId);
    return [
      {
        ...mode,
        label: copy.title,
        headline: copy.body,
        pathLabel: '',
        screenshotSrc: image.publicUrl,
        screenshotAlt: copy.alt,
        screenshotWidth: image.width,
        screenshotHeight: image.height,
      },
    ];
  }),
};
