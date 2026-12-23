import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SmartLinkClaimView } from '@/components/features/smart-links/SmartLinkClaimView';
import { MAKE_LINK_DIRECTORY_INSTRUCTIONS } from '@/lib/smart-link-mvp/contract';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/smart-link-mvp/artist-credits.server', () => ({
  loadCreditProfiles: vi.fn(),
  scheduleSmartLinkArtistCredits: vi.fn(),
}));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkPageByCode: vi.fn(),
}));

/**
 * A verified claim gives the artist their profile, not the /l link: there is
 * no owner on smart_links and no redirect after a claim (JOV-17866). Until the
 * link handoff ships (JOV-17866 part 2), no public claim surface may promise
 * the link itself.
 */
const LINK_OWNERSHIP =
  /\b(own|owns|owning|ownership|claim|claims|claiming|control|manage|edit)\b[^.]{0,30}\b(this|the|your|a) (jovie )?(smart )?link\b|\blink (becomes|is) yours\b/i;

describe('/l claim surfaces promise only the profile claim', () => {
  it('the claim view offers the artist profile and fan capture, not the link', () => {
    const { container } = render(
      <SmartLinkClaimView
        code='abcd2345'
        title='Midnight Drive'
        rows={[
          {
            name: 'Nova Reyes',
            profile: { handle: 'novareyes', isClaimed: false },
          },
        ]}
      />
    );
    const text = container.textContent ?? '';
    expect(text).not.toMatch(LINK_OWNERSHIP);
    expect(text).toMatch(/Claim Your Artist Profile/);
    expect(text).toMatch(/collect fans/);
  });

  it('the claim page title names the profile, not the link', async () => {
    const page = await import('./page');
    expect(String(page.metadata.title)).not.toMatch(LINK_OWNERSHIP);
    expect(page.metadata.title).toBe('Claim your artist profile');
  });

  it('agent directory instructions do not tell agents the link is claimable', () => {
    expect(MAKE_LINK_DIRECTORY_INSTRUCTIONS).not.toMatch(
      /stays unclaimed until|link stays unclaimed/i
    );
    expect(MAKE_LINK_DIRECTORY_INSTRUCTIONS).toMatch(/profile, not the link/);
  });

  it('the guard catches the old ownership wording', () => {
    expect('Claim yours to own this link and your page.').toMatch(
      LINK_OWNERSHIP
    );
    expect('Claim this Jovie link').toMatch(LINK_OWNERSHIP);
  });
});
