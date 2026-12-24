/**
 * Deterministic, source-backed fixture for the Links screen-certification /
 * PR visual-capture producer. It lets `loadLinksWorkspaceData` — the data
 * path for `web.links` — respond without a database, so Capture changed UI
 * and Product Screenshots can render `/app/links` against a production build
 * with `DATABASE_URL=postgresql://localhost/noop`.
 *
 * Admission is gated by `isScreenCertAppShellFixtureProfile()`
 * (apps/web/lib/screen-cert/app-shell-fixture-gate.ts) — the exact reserved
 * profile id plus `isRenderFixtureEnabled()`, which fails closed on a real
 * production deployment.
 *
 * Never import this module from a non-fixture code path, and never widen
 * the admission check beyond the exact reserved profile id.
 */
import type { LinkRow } from '../links-model';

export const SCREEN_CERT_LINKS_SELECTED_ID = 'release-screen-cert-1';
export const SCREEN_CERT_LINKS_SELECTED_TITLE = 'Night Ferry';

export const SCREEN_CERT_LINKS_FIXTURE: readonly LinkRow[] = [
  {
    id: 'profile',
    jovieUrl: 'https://jov.ie/ivolindqvist',
    title: 'Ivo Lindqvist',
    type: 'Profile',
    destination: 'https://jov.ie/ivolindqvist',
    status: 'active',
    clicks: 42,
    clicksLabel: 'clicks',
    campaign: null,
    utmSummary: null,
    entityHref: '/app/chat?panel=profile',
    createdAt: null,
  },
  {
    id: SCREEN_CERT_LINKS_SELECTED_ID,
    jovieUrl: 'https://jov.ie/ivolindqvist/night-ferry',
    title: SCREEN_CERT_LINKS_SELECTED_TITLE,
    type: 'Release',
    destination:
      'https://open.spotify.com/search/Night%20Ferry%20Ivo%20Lindqvist',
    status: 'active',
    clicks: 17,
    clicksLabel: '7d clicks',
    campaign: 'Winter Shows',
    utmSummary: 'qr_code / print',
    entityHref: '/app/releases/screen-cert-release-1/tasks',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'source-screen-cert-poster',
    jovieUrl: 'https://jov.ie/s/ivo-stockholm-poster',
    title: 'Stockholm show poster',
    type: 'Event',
    destination: 'https://jov.ie/ivolindqvist/night-ferry',
    status: 'active',
    clicks: 9,
    clicksLabel: 'scans',
    campaign: 'Winter Shows',
    utmSummary: 'qr_code / print / winter-shows',
    entityHref: null,
    createdAt: '2026-11-02T00:00:00.000Z',
  },
];
