import { loadFactoryBrief } from './brief';

const legacy = loadFactoryBrief('solutions', 'founders');
export const editorialFoundersBrief = {
  ...legacy,
  media: legacy.media.map(entry => ({
    ...entry,
    input: {
      ...entry.input,
      editorial: {
        benefit: 'Explain the tested product action',
        focalDetail: 'One action',
        rationale: 'Use the verified capture',
        fallback: 'Retain the benefit text',
        alternatives: [
          { medium: 'video' as const, reason: 'Motion is unnecessary' },
        ],
      },
    },
  })),
};
