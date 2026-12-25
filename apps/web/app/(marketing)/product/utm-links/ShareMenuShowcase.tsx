import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';
import { ShareMenuShowcaseView } from './ShareMenuShowcaseView';
import { getShareMenuPreview } from './share-menu-preview';

/**
 * The Share menu open on a Work row (JOV-17951). The server works the menu
 * out with `buildShareAction`, the builder the app's row menu uses, and
 * hands it to the view as plain props, so the page HTML carries the markup
 * once. Static and final in the HTML: nothing opens, grows or navigates.
 */
export function ShareMenuShowcase() {
  return (
    <ShareMenuShowcaseView
      release={{
        title: FEATURE_DEMO_RELEASE.title,
        details: FEATURE_DEMO_RELEASE.details,
        coverSrc: FEATURE_DEMO_RELEASE.coverSrc,
      }}
      columns={getShareMenuPreview()}
    />
  );
}
