import { getFounderAlertEmail } from '@/lib/email/templates/founder-alert';

export const founderAlertCase = {
  id: 'founder-alert',
  file: 'lib/email/templates/founder-alert.ts',
  fromArtist: false,
  build: () =>
    getFounderAlertEmail({
      headline: 'New sign-up: Demo Artist',
      lines: ['Artist on Spotify, 1,204 followers'],
    }),
};
