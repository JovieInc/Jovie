import type { PGlite } from '@electric-sql/pglite';
import type { UIMessage } from 'ai';
import { expect, it, vi } from 'vitest';
import { resolveCheckoutSuccessView } from '@/app/billing/success/checkout-success-state';
import { deriveAddressStep } from '@/components/features/onboarding/onboardingAddressStepTurn';
import {
  decideFallbackTurn,
  resolveGuardedStep,
} from '@/lib/chat/onboarding-script/engine';
import { ONBOARDING_GUARDED_STEPS } from '@/lib/chat/onboarding-script/widget-events';
import { resolveClaimRedirect } from '@/lib/claim/artist-offer-claim';
import type { DbOrTransaction } from '@/lib/db';
import {
  hasOnboardingUpgradeOfferState,
  ONBOARDING_UPGRADE_OFFER_EVENTS,
} from '@/lib/onboarding/upgrade-offer';
import { getSpotifyProfileIdentityConflict } from '@/lib/profile/spotify-profile-identity';
import { readReturnableHold } from '@/lib/waitlist/held-admission';
import {
  HANDLE_CHECKED_PART,
  HANDLE_CONFIRMED_PART,
  messagesThroughArtistConfirm,
  assistantMessage as reply,
  SOCIAL_ATTACHED_PART,
  SOCIAL_PROPOSED_PART,
  turnStateFor,
  userMessage as user,
} from '../../unit/lib/chat/onboarding-script/onboarding-script-test-fixtures';
import known from './known.json';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server-analytics', () => ({}));
vi.mock('@/lib/entitlements/server', () => ({}));
vi.mock('@/lib/waitlist/daily-place', () => ({}));
vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  return { db: drizzle(new PGlite()) };
});

import { db } from '@/lib/db';

it('walks every guarded step, including restored choices, holds and payment', async () => {
  const visited = new Set<string>();
  const check = (
    step: string,
    uiMessages: UIMessage[],
    selectedArtistId?: string
  ) => {
    const state = turnStateFor(uiMessages);
    expect(resolveGuardedStep({ uiMessages, state, selectedArtistId })).toBe(
      step
    );
    visited.add(step);
  };
  const first = [user('hey')];
  check('role', first);
  const search = [
    ...first,
    reply('Pick', [
      {
        toolName: 'searchSpotifyArtist',
        output: { action: 'open_artist_picker', query: null },
      },
    ]),
  ];
  check('artist_search', search);
  check('artist_select', search, 'artist-1');
  const scratch = [
    ...search,
    user('Not listed', { onboardingEvent: 'artist_none_of_these' }),
  ];
  check('handle', scratch);
  const address = [
    ...messagesThroughArtistConfirm(),
    reply('Address', [HANDLE_CHECKED_PART]),
  ];
  check('handle', address);
  expect(deriveAddressStep(address, false)?.suggestedHandle).toBe('testartist');
  const keep = (handle: string) =>
    user('Confirmed handle @' + handle, {
      onboardingEvent: 'handle_confirmed',
      handle,
    });
  check('contact', [...scratch, keep('scratch')]);
  const saved = [...address, keep('testartist')];
  expect(deriveAddressStep(saved, true)?.savingHandle).toBe('testartist');
  check('contact', saved);
  const social = [
    ...saved,
    reply('Attach', [HANDLE_CONFIRMED_PART, SOCIAL_PROPOSED_PART]),
  ];
  check('social', social);
  check('contact', [...social, reply('Attached', [SOCIAL_ATTACHED_PART])]);
  const decide = (uiMessages: UIMessage[]) =>
    decideFallbackTurn({ uiMessages, state: turnStateFor(uiMessages) });
  const { toolEvents } = await decide(saved);
  expect(toolEvents.map(t => t.output.action)).toEqual([
    'handle_confirmed',
    'propose_next_step',
    'propose_checkout',
  ]);
  expect(toolEvents.at(-1)?.output.handoffUrl).toBe('/onboarding/checkout');
  const done = [...saved, reply('Save', toolEvents)];
  check('waitlist_or_complete', done);
  const again = await decide([...done, keep('newname')]);
  expect(again.toolEvents[0].output.action).toBe(
    known.includes('A/change-address')
      ? 'propose_social_link'
      : 'handle_confirmed'
  );
  if (!known.includes('A/change-address'))
    expect(again.toolEvents[0].output.handle).toBe('newname');
  expect([...visited].sort()).toEqual([...ONBOARDING_GUARDED_STEPS].sort());

  const sql = (db as unknown as { $client: PGlite }).$client;
  await sql.exec(`create table creator_profiles(id text,spotify_id text,is_claimed boolean,user_id text);
 create table waitlist_audit_logs(waitlist_entry_id text,to_status text,metadata jsonb,created_at timestamp);
 create table server_analytics_events(id text,source_entity_id text,source_entity_type text,event_name text);`);
  const client = db as DbOrTransaction;
  const viewer = {
    signedIn: false,
    isSubscriber: false,
    hasClaimedProfile: false,
  };
  const artist = {
    name: 'Lumen Vale',
    spotifyId: 'artist-1',
    followers: 200,
    profile: { username: 'lumenvale', isClaimed: false },
  };
  expect(
    await getSpotifyProfileIdentityConflict(client, artist.spotifyId, null)
  ).toBeNull();
  await sql.exec(
    "insert into creator_profiles values ('p','artist-1',false,null)"
  );
  expect(
    await getSpotifyProfileIdentityConflict(client, artist.spotifyId, null)
  ).toBe(known.includes('B/unclaimed') ? 'artist_already_has_profile' : null);
  expect(resolveClaimRedirect({ viewer, artist })).toBe(
    '/lumenvale/claim?next=auth'
  );
  expect(
    resolveClaimRedirect({ viewer, artist: { ...artist, followers: 7500000 } })
  ).toContain('spotify_url=');
  await sql.exec('update creator_profiles set is_claimed=true');
  expect(
    await getSpotifyProfileIdentityConflict(client, artist.spotifyId, null)
  ).toBe('artist_already_has_profile');
  for (const hold of [
    'hold_auto_accept_disabled',
    'hold_support_load',
    'hold_open_learnings',
    'hold_capacity_full',
    'hold_golden_path_not_green',
    'hold_learnings_unavailable',
    'hold_outranked',
  ] as const) {
    const held = await decideFallbackTurn({
      uiMessages: saved,
      state: {
        ...turnStateFor(saved, true),
        goldenPathHold: hold,
        goldenPathVerdict: 'BLOCKED',
      },
    });
    expect(held.toolEvents[1].output.decision).toMatchObject({
      kind: 'waitlist',
      goldenPathHold: hold,
    });
    check('waitlist_or_complete', [...saved, reply('Held', held.toolEvents)]);
    await sql.query(
      "insert into waitlist_audit_logs values ($1,'waitlisted',$2,now())",
      [hold, { goldenPathHold: hold }]
    );
    expect(await readReturnableHold(client, hold)).toBe(
      known.includes('C/' + hold) ? null : hold
    );
  }
  for (const [kind, event] of Object.entries(ONBOARDING_UPGRADE_OFFER_EVENTS)) {
    await sql.query(
      "insert into server_analytics_events values ('e',$1,'creator_profile',$2)",
      [kind, event]
    );
    expect(await hasOnboardingUpgradeOfferState(kind)).toBe(
      kind === 'dismissed' || known.includes('E/' + kind)
    );
  }
  for (const status of ['pending', 'unconfirmed', 'confirmed'] as const) {
    const paid = status === 'confirmed';
    const view = resolveCheckoutSuccessView({
      checkoutSessionId: 'cs_test_signup',
      isSessionPlanPending: status === 'pending',
      validatedSessionPlan: paid ? 'pro' : null,
      confirmationStatus: status,
      paymentStatus: paid ? 'paid' : null,
    });
    expect(view.kind).toBe(
      paid ? 'success' : status === 'pending' ? 'pending' : 'recovery'
    );
  }
  await sql.close();
});
