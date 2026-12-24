import { APP_NAME } from '@/constants/app';

/** /alternatives/[slug] section headings (copy-in-data; sentence case per .claude/rules/ui.md). */
export const ALTERNATIVE_PAGE_COPY = {
  whySwitchHeading: 'Why consider a different profile',
  featuresHeading: `What you get with ${APP_NAME}`,
  ctaHeading: `Start with a free ${APP_NAME} profile`,
} as const;
