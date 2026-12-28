'use client';

import dynamic from 'next/dynamic';

/**
 * Few visits show the survey, so its card loads in its own chunk. It still
 * renders on the server, so it never shifts the page.
 */
export const PmfSurveyCardLazy = dynamic(() =>
  import('@/components/features/pmf-survey/PmfSurveyCard').then(
    module => module.PmfSurveyCard
  )
);
