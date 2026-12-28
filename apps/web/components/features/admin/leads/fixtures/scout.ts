import {
  applyScoutAction,
  emptyReview,
  type ScoutRow,
  scoutCommand,
} from '@/lib/leads/scout';
import type { AdminLead } from '@/lib/queries';
export const lead: AdminLead = {
  id: '7cc3db9d-6315-487d-ab66-c4cdb6c9531c',
  linktreeHandle: 'cobalt-south',
  linktreeUrl: 'https://studio.example.jp/south',
  displayName: 'Cobalt Envelope',
  status: 'discovered',
  sourcePlatform: 'manual',
  fitScore: null,
  hasPaidTier: null,
  hasSpotifyLink: false,
  hasInstagram: false,
  hasTrackingPixels: false,
  trackingPixelPlatforms: [],
  musicToolsDetected: [],
  contactEmail: 'hello@studio.example.jp',
  createdAt: '2026-12-27T10:00:00Z',
};
export const today = '2026-12-27';
export const source = {
  url: 'https://studio.example.jp/tour',
  date: today,
  status: 'confirmed',
} as const;
export const row: ScoutRow = {
  ...emptyReview(),
  leadId: lead.id,
  identity: 'a'.repeat(64),
  today,
  contactEmail: lead.contactEmail,
  holds: { represented: false, relationship: false, badAddress: false },
  facts: [{ key: 'site', source }],
};
export const eligible: ScoutRow = {
  ...row,
  checks: {
    adult: 'yes',
    unrelated: 'yes',
    unrepresented: 'yes',
    address: 'yes',
    proof: source,
  },
};

export const north = {
  ...lead,
  id: 'a018eaf9-196d-4b48-ab40-87952ab0b827',
  linktreeHandle: 'cobalt-north',
  contactEmail: 'north@studio.example.jp',
};
export const artists = [north, lead];
const LEADS_PATH = '/api/admin/leads';
export function stubScout() {
  const original = globalThis.fetch;
  const rows: ScoutRow[] = [
    { ...row, leadId: north.id, contactEmail: north.contactEmail, facts: [] },
    {
      ...eligible,
      facts: [
        ...eligible.facts,
        { key: 'press', source },
        { key: 'paidTool', source: { ...source, status: 'dead' } },
      ],
    },
  ];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), window.location.href);
    if (url.pathname === LEADS_PATH)
      return Response.json({ rows: artists, total: artists.length });
    if (url.pathname !== `${LEADS_PATH}/scout`)
      return Response.json(
        { error: 'Not available in this story.' },
        { status: 404 }
      );
    if (init?.method !== 'POST') return Response.json({ rows });
    const command = scoutCommand.parse(JSON.parse(String(init.body)));
    const row = rows.find(r => r.leadId === command.leadId);
    if (!row)
      return Response.json({ error: 'Missing artist.' }, { status: 404 });
    const result = applyScoutAction(
      row,
      command,
      row.holds,
      new Date(`${today}T12:00:00Z`)
    );
    if ('error' in result) return Response.json(result, { status: 409 });
    Object.assign(row, result);
    return Response.json({ revision: result.revision });
  };
  return () => {
    globalThis.fetch = original;
  };
}
