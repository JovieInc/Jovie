import type { ComponentProps } from 'react';
import type { MatrixRow } from '@/app/app/(shell)/admin/shipping/ShippingMatrix';
import type {
  AdminCreatorProfileRow,
  AdminUserRow,
  FounderReviewItem,
} from '@/lib/admin/types';
import type { ContactCertificationInspection } from '@/lib/contacts/certification';
import type { OvieCertificationRow } from '@/lib/ovie/certifications/types';
import type { OperationalTask } from '@/lib/ovie/shipping-state/contract';
import type { Contact } from '@/types';
import type { AdminContactRow } from './contacts-table/AdminContactsTable';
import type { AdminFeedbackTable } from './feedback-table/AdminFeedbackTable';
import { outboundFixtureRow } from './outbound/outbound-fixtures';

type Feedback = ComponentProps<typeof AdminFeedbackTable>['items'][number];
export const adminRailCases = ['full', 'new', 'long'] as const;
export type AdminRailCase = (typeof adminRailCases)[number];

const at = '2026-04-12T10:15:00.000Z';
const origin = 'https://studio.example.invalid';
const portrait =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="midnightblue"/><circle cx="32" cy="32" r="21" fill="peachpuff"/></svg>'
  );

// Create fresh records per render so mutating a test cannot change another case.
export function adminRailFixtures(variant: AdminRailCase) {
  const full = variant !== 'new';
  const suffix =
    variant === 'long' ? ' ' + 'LuminousGlassObservatory'.repeat(8) : '';
  const name = 'Quillfin Orbit' + suffix;
  const handle = 'fixture-quillfin-' + variant;
  const email = full ? handle + '@studio.example.invalid' : null;
  const avatarUrl = full ? portrait : null;
  const socialLinks = full
    ? ['instagram', 'bandcamp', 'spotify'].map(platform => ({
        id: 'fixture-' + platform,
        platform,
        platformType: platform,
        url: origin + '/' + platform,
        displayText: 'Quillfin on ' + platform,
      }))
    : [];
  const creator: AdminCreatorProfileRow = {
    id: 'fixture-creator-' + variant,
    username: handle,
    usernameNormalized: handle,
    avatarUrl,
    displayName: name,
    bio: full ? 'A duet of glass and bells.' : null,
    genres: full ? ['Ambient', 'Electronic'] : [],
    isVerified: false,
    isFeatured: false,
    marketingOptOut: false,
    isClaimed: false,
    claimToken: null,
    claimTokenExpiresAt: null,
    userId: null,
    createdAt: new Date(at),
    identityEnrichment: full
      ? {
          status: 'enriched',
          observedAt: at,
          shareReady: true,
          linkCount: socialLinks.length,
          verifiedCount: socialLinks.length,
          sources: { musicfetch: 'verified', musicbrainz: 'verified' },
          conflicts: [],
        }
      : null,
    ingestionStatus: 'idle',
    lastIngestionError: null,
    location: full ? 'Bellglass' : null,
    hometown: full ? 'Reed Cove' : null,
    activeSinceYear: full ? 2020 : null,
    socialLinks,
  };
  const creatorContact: Contact = {
    id: creator.id,
    username: handle,
    displayName: name,
    avatarUrl,
    socialLinks: socialLinks.map(link => ({
      ...link,
      label: link.displayText,
    })),
  };
  const user: AdminUserRow = {
    id: 'fixture-user-' + variant,
    clerkId: full ? 'fixture-auth' : null,
    name,
    email,
    userStatus: 'active',
    createdAt: new Date(at),
    deletedAt: null,
    isPro: full,
    stripeCustomerId: full ? 'fixture-customer' : null,
    stripeSubscriptionId: full ? 'fixture-subscription' : null,
    plan: full ? 'pro' : 'free',
    profileUsername: full ? handle : null,
    founderWelcomeSentAt: null,
    welcomeFailedAt: null,
    outboundSuppressedAt: null,
    suppressionFailedAt: null,
    profileCreatedAt: full ? new Date(at) : null,
    profileOrigin: full ? 'onboarding' : null,
    socialLinks: full ? socialLinks : undefined,
  };
  const contact: AdminContactRow = {
    dedupeKey: 'fixture-contact-' + variant,
    stage: full ? 'approved' : 'suggested',
    overrideStage: null,
    displayName: name,
    email,
    handle: full ? handle : null,
    avatarUrl,
    sources: full ? ['website'] : [],
    tags: full ? ['Studio', 'Collective'] : [],
    network: false,
    certifiedAt: null,
    stageAt: full ? at : null,
    activityAt: full ? at : null,
    firstSeenAt: at,
    userId: null,
    creatorProfileId: full ? creator.id : null,
    leadId: null,
    waitlistEntryId: null,
  };
  const evidence: ContactCertificationInspection | null = full
    ? {
        evidenceRevision: 'fixture-revision',
        status: 'human_reviewed',
        canCertify: true,
        coverage: {
          confirmed: 1,
          rejected: 0,
          unresolved: 0,
          stale: 0,
          sourceClassesChecked: ['website'],
          missingSourceClasses: [],
        },
        items: [
          {
            key: 'canonical:display-name',
            revision: 'fixture-name',
            category: 'identity',
            label: 'Display Name',
            value: name,
            url: origin,
            source: 'Website',
            observedAt: at,
            confidence: 0.97,
            rationale: 'Matches the studio credit.',
            freshness: 'fresh',
            decision: 'yes',
          },
        ],
      }
    : null;
  const feedback: Feedback = {
    id: 'fixture-feedback-' + variant,
    message: full
      ? 'The last filter disappears when I reopen the list.'
      : 'Please save filters.',
    source: 'dashboard',
    status: 'pending',
    classification: full ? 'bug_verifiable' : null,
    disposition: 'pending',
    createdAtIso: at,
    dismissedAtIso: null,
    user: { id: user.id, name, email, clerkId: user.clerkId },
    context: full ? { pathname: '/fixture/filters', width: 390 } : {},
  };
  const outbound = outboundFixtureRow({
    leadId: 'fixture-lead-' + variant,
    name,
    handle,
    avatarUrl,
    dedupeKey: contact.dedupeKey,
    sourceUrl: origin,
    profilePath: full ? '/' + handle : null,
    whyNow: null,
    channel: full ? 'email' : null,
    message: full
      ? {
          channel: 'email',
          subject: 'Studio notes',
          body: 'Could you check the studio credits before the next rehearsal?',
          revision: null,
        }
      : null,
  });
  const task: OperationalTask = {
    id: `linear:FIXTURE-${variant}`,
    linearIdentifier: 'FIXTURE-' + variant,
    linearUrl: full ? origin + '/task' : null,
    title: 'Check filter persistence' + suffix,
    workflowState: full ? 'in-review' : 'queued',
    priority: full ? 'high' : 'none',
    attempt: full ? 2 : null,
    retryAt: null,
    sourceRevision: full ? 'abcdef012345' : null,
    updatedAt: full ? at : null,
    pullRequest: full
      ? {
          number: 42,
          url: origin + '/change',
          branch: 'codex/fixture-filter',
          agent: 'codex',
          isDraft: false,
          checks: { rollup: 'failure', failing: ['Keyboard navigation'] },
          queuePosition: null,
          queueState: null,
          createdAt: at,
        }
      : null,
  };
  const pr = task.pullRequest;
  const shipping: MatrixRow = {
    id: task.id,
    identifier: task.linearIdentifier,
    title: 'Ship filter persistence' + suffix,
    stage: task.workflowState,
    attention: full ? 'failing' : 'ok',
    prNumber: pr?.number ?? null,
    prUrl: pr?.url ?? null,
    linearUrl: task.linearUrl,
    branch: pr?.branch ?? null,
    agent: pr?.agent ?? null,
    checksRollup: pr?.checks.rollup ?? 'unknown',
    failingChecks: pr?.checks.failing ?? [],
    queuePosition: pr?.queuePosition ?? null,
    queueState: pr?.queueState ?? null,
    sha: task.sourceRevision,
    createdAt: pr?.createdAt ?? null,
    updatedAt: task.updatedAt,
    attempt: task.attempt,
    retryAt: task.retryAt,
    transition: full ? 'Entered review' : null,
  };
  const subject = {
    id: 'fixture-filters-' + variant,
    kind: 'feature' as const,
    title: 'Saved filters' + suffix,
  };
  const review: FounderReviewItem = {
    id: subject.id,
    title: subject.title,
    registry: 'feature',
    eyebrow: 'Search',
    scope: 'capability',
    description: full ? 'Restore chosen filters when the list opens.' : '',
    status: full ? 'Ready' : 'Collecting',
    access: 'Standard',
    source: 'Fixture guide',
    gate: 'None',
    readiness: full ? 'ready' : 'collecting',
    readinessReason: full ? 'Keyboard checks passed.' : 'Collecting evidence.',
    media: full
      ? [
          {
            kind: 'image',
            src: portrait,
            alt: 'Amber circle',
            label: 'Filter Icon',
            dedicated: true,
          },
        ]
      : [],
    certificationPacket: {
      contract: 'jovie.certification/v1',
      subject,
      source: null,
      canonicalReferences: [],
      invariantEvaluation: [],
      testsCoverage: full
        ? [
            {
              id: 'fixture-check',
              tier: 'tests_coverage',
              status: 'passed',
              sourceSha: null,
              ref: origin + '/checks',
              digest: null,
              summary: 'Keyboard checks passed',
            },
          ]
        : [],
      visualProof: [],
      requiredVariants: [],
      itemMedia: [],
    },
    decisionEvidenceDigest: 'fixture-digest-' + variant,
    certificationState: full ? 'review_ready' : 'working',
  };
  const status = full ? 'passed' : 'missing';
  const certification: OvieCertificationRow = {
    id: 'feature_registry:' + subject.id,
    domain: 'feature_registry',
    surface: 'Search',
    owner: full ? 'Fixture studio' : null,
    subject,
    state: full ? 'review_ready' : 'working',
    tiers: {
      canonical_source: status,
      invariant_evaluation: status,
      tests_coverage: status,
      visual_proof: status,
      canonical_references: status,
      required_variants: status,
      ci: 'pending',
      queue_merge: 'pending',
      deploy: 'pending',
      runtime_dogfood: 'pending',
    },
    evidence: full
      ? [
          {
            id: 'fixture-check',
            tier: 'tests_coverage',
            status: 'passed',
            summary: 'Keyboard checks passed',
            href: origin + '/checks',
            ref: 'Keyboard report',
          },
        ]
      : [],
    blockers: [],
    staleFounderLock: false,
    updatedAt: at,
    links: full
      ? [{ kind: 'doc', href: origin + '/guide', label: 'Filter Guide' }]
      : [],
    history: full
      ? [
          {
            at,
            kind: 'audit',
            type: 'check',
            summary: 'Verified keyboard navigation',
            actor: 'Fixture runner',
          },
        ]
      : [],
    decision: {
      available: full,
      reason: full ? null : 'Collecting evidence.',
      evidenceDigest: review.decisionEvidenceDigest,
      currentDecision: null,
    },
    source: full
      ? {
          repository: 'fixture/studio',
          sha: 'abcdef012345',
          paths: ['filters.ts'],
        }
      : null,
  };
  return {
    creator,
    creatorContact,
    user,
    contact,
    evidence,
    timeline: full
      ? [
          {
            id: 'fixture-transition',
            fromStage: 'suggested' as const,
            toStage: contact.stage,
            actorType: 'Operator',
            createdAt: at,
          },
        ]
      : [],
    feedback,
    outbound,
    review,
    shipping,
    certification,
    task,
  };
}
