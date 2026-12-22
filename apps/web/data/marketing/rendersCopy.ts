/**
 * /renders fixture copy (copy-in-data; not raw JSX literals). Dev-only render
 * surfaces gated by the render fixture policy; not indexed marketing copy.
 */
export const RENDERS_COPY = {
  index: {
    title: 'Marketing Renders',
    description:
      'Real profile components rendered with curated demo data. Use these for landing page screenshots.',
    chromeHintPrefix: 'Add ',
    chromeHintSuffix: ' to show Jovie branding and menu. Add',
    widthHintSuffix: ' to change render width.',
    surfacesHeading: 'Named Surfaces',
  },
  state: {
    unknownStatePrefix: 'Unknown State:',
    availableStates: 'Available states:',
  },
} as const;
