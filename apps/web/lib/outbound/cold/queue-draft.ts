import {
  lintOutreach,
  OUTREACH_GATE_VERSION,
  OUTREACH_POLICY,
  type RecipientPersona,
} from '@jovie/copy';
import { z } from 'zod';
import {
  type OutboundTarget,
  outboundCopyRevision,
  outboundTargetRevision,
} from '../approval';
import type { OutboundCopy } from '../types';
import { type ColdComplianceContext, checkColdCompliance } from './compliance';
import {
  type ColdArtifactFacts,
  coldDraftFacts,
  composeColdSequence,
} from './draft';

/** Read-only inputs, bound to the exact profile and recipient being reviewed. */
export interface ColdQueueDraftContext {
  readonly persona?: RecipientPersona | null;
  readonly verdict?: unknown;
  readonly threshold?: number;
  readonly profileId: string;
  readonly recipientEmail: string;
  readonly artifact: ColdArtifactFacts;
  readonly fromName: string;
  readonly fromAddress: string;
  readonly compliance: ColdComplianceContext;
}

/** Email-only: the cold sequence/compliance contract does not cover DMs. */
export function coldCandidate(
  target: OutboundTarget,
  context: ColdQueueDraftContext | null | undefined,
  saved: (OutboundCopy & { readonly revision: string }) | null,
  now: Date
): (OutboundCopy & { readonly revision: string | null }) | null {
  if (
    !context ||
    context.profileId !== target.creatorProfileId ||
    context.recipientEmail !== target.contactEmail?.trim().toLowerCase()
  )
    return null;
  const facts = context.artifact;
  if (
    !facts.artistName.trim() ||
    !Number.isSafeInteger(facts.releaseCount) ||
    facts.releaseCount < 0 ||
    !Number.isSafeInteger(facts.platformCount) ||
    facts.platformCount < 0
  )
    return null;
  if (saved && saved.channel !== 'email') return null;
  const draft = saved ? null : composeColdSequence(facts, now);
  if (draft?.lint.length) return null;
  const step = draft?.steps[0];
  const copy =
    saved ??
    (step
      ? {
          channel: 'email' as const,
          subject: step.subject,
          body: step.body,
          revision: null,
        }
      : null);
  if (
    !copy ||
    !lintOutreach(
      { subject: copy.subject ?? '', body: copy.body },
      { facts: coldDraftFacts(facts) }
    ).ok
  )
    return null;
  return checkColdCompliance(
    {
      fromName: context.fromName,
      fromAddress: context.fromAddress,
      subject: copy.subject ?? '',
      body: copy.body,
    },
    context.compliance
  ).ok
    ? copy
    : null;
}

export const verdictSchema = z.object({
  version: z.literal(OUTREACH_GATE_VERSION),
  source: z.string(),
  revision: z.string(),
  status: z.enum(['pass', 'drop', 'blocked']),
  firstDraftPass: z.boolean(),
  yes: z.number().int().min(0).max(OUTREACH_POLICY.samples),
  passYes: z
    .number()
    .int()
    .min(OUTREACH_POLICY.passYes)
    .max(OUTREACH_POLICY.samples),
  rewrite: z.object({ subject: z.string(), body: z.string() }).nullable(),
});

export const verdictKey = (revision: string) =>
  `cold:verdict:${OUTREACH_GATE_VERSION}:${revision}`;
export const CLAIM_MARKER = 'https://jov.ie/claim/REDACTED';

export function coldQueueDraft(...args: Parameters<typeof coldCandidate>) {
  const [target, context, , now] = args;
  const source = coldCandidate(...args);
  const parsed = verdictSchema.safeParse(context?.verdict);
  if (!source || !context?.persona || !parsed.success) return null;
  const v = parsed.data;
  const targetRevision = outboundTargetRevision(target);
  if (
    v.status !== 'pass' ||
    v.yes < Math.max(v.passYes, context.threshold ?? OUTREACH_POLICY.passYes) ||
    v.source !== outboundCopyRevision(targetRevision, source)
  )
    return null;
  const copy = v.rewrite
    ? {
        channel: 'email' as const,
        subject: v.rewrite.subject,
        body: v.rewrite.body.replaceAll(
          CLAIM_MARKER,
          () => context.artifact.claimUrl
        ),
        revision: v.revision,
      }
    : source;
  if (outboundCopyRevision(targetRevision, copy) !== v.revision) return null;
  if (!v.rewrite) return source;
  if (!coldCandidate(target, context, { ...copy, revision: v.revision }, now))
    return null;
  return { ...copy, revision: null };
}
