import {
  type JudgeTransport,
  OUTREACH_GATE_VERSION,
  OUTREACH_POLICY,
  runSimulatedYesGate,
  selectSimulator,
} from '@jovie/copy';
import { z } from 'zod';
import type { RecordBackend } from '@/lib/ovie/mcp/store';
import { coldEmailRevisionPrompt } from '@/prompts/cold-email';
import { outboundCopyRevision } from '../approval';
import type { ColdJob } from '../queue.server';
import { coldDraftFacts } from './draft';
import { CLAIM_MARKER, verdictKey, verdictSchema } from './queue-draft';

const rewritten = z.object({
  subject: z
    .string()
    .trim()
    .min(1)
    .max(250)
    .regex(/^[^\r\n]+$/u),
  body: z.string().trim().max(2000),
});

export async function simulateColdJob(
  job: ColdJob,
  store: RecordBackend,
  transport: JudgeTransport,
  models: string[],
  passYes: number
) {
  const { context, copy, source, targetRevision } = job;
  const key = verdictKey(source);
  const prior = await store.get(key);
  const existing = verdictSchema.safeParse(prior);
  if (
    existing.success &&
    existing.data.status !== 'blocked' &&
    existing.data.passYes >= passYes
  )
    return;
  const claim = context.artifact.claimUrl;
  const mask = (text: string) =>
    text
      .replaceAll(claim, CLAIM_MARKER)
      .replaceAll(/https:\/\/jov\.ie\/claim\/[^\s]+/gu, CLAIM_MARKER);
  const draft = {
    subject: mask(copy.subject ?? ''),
    body: mask(copy.body),
    writerModel: copy.revision ? 'human/edit' : 'jovie/cold-template',
  };
  const writer = selectSimulator(
    [...models].reverse(),
    draft.writerModel,
    transport.available
  );
  const result = await runSimulatedYesGate({
    draft,
    persona: context.persona ?? null,
    transport,
    simulators: models,
    passYes,
    facts: coldDraftFacts(context.artifact),
    rewrite: async ({ previous, critique, persona }) => {
      if (!writer || !selectSimulator(models, writer, transport.available))
        throw new Error('Independent simulator unavailable for this writer');
      const answer = await transport({
        model: writer,
        system: coldEmailRevisionPrompt(CLAIM_MARKER),
        prompt: JSON.stringify({ previous, critique, persona }),
      });
      const next = rewritten.parse(JSON.parse(answer));
      if (
        next.body.split(CLAIM_MARKER).length !== 2 ||
        /https?:\/\//iu.test(next.subject + next.body.replace(CLAIM_MARKER, ''))
      )
        throw new Error('Expected only the original claim link');
      return { ...next, writerModel: writer };
    },
  }).catch(() => null);
  if (!result) {
    const blocked = verdictSchema.parse({
      version: OUTREACH_GATE_VERSION,
      source,
      revision: source,
      rewrite: null,
      status: 'blocked',
      firstDraftPass: false,
      yes: 0,
      passYes,
    });
    if (prior == null) await store.setIfAbsent(key, blocked, 31536000);
    else await store.compareAndSet(key, prior, blocked, 31536000);
    throw new Error('Simulation unavailable');
  }
  const rewrite =
    result.status === 'pass' && result.rounds.length > 1
      ? { subject: result.draft.subject ?? '', body: result.draft.body }
      : null;
  const revision = rewrite
    ? outboundCopyRevision(targetRevision, {
        channel: 'email',
        subject: rewrite.subject,
        body: rewrite.body.replace(CLAIM_MARKER, () => claim),
      })
    : source;
  const simulation = result.rounds.at(-1)?.simulation;
  const verdict = verdictSchema.parse({
    version: OUTREACH_GATE_VERSION,
    source,
    revision,
    rewrite,
    status:
      result.status === 'drop' &&
      result.rounds.some(round => round.simulation?.answers.some(a => a.error))
        ? 'blocked'
        : result.status,
    firstDraftPass: result.firstDraftPass,
    yes: simulation?.yes ?? 0,
    passYes: result.passYes,
  });
  const recorded =
    prior == null
      ? await store.setIfAbsent(key, verdict, 31536000)
      : await store.compareAndSet(key, prior, verdict, 31536000);
  if (recorded && rewrite && revision !== source) {
    await store.setIfAbsent(
      verdictKey(revision),
      { ...verdict, source: revision, rewrite: null, derivedFrom: source },
      31536000
    );
  }
}

export const outcomeSchema = z.object({
  revision: z.string().length(64),
  yes: z
    .number()
    .int()
    .min(OUTREACH_POLICY.passYes)
    .max(OUTREACH_POLICY.samples),
  sentAt: z.iso.datetime(),
  positiveReply: z.boolean().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
});

export async function recordColdOutcome(
  store: RecordBackend,
  revision: string,
  at: Date,
  positiveReply: boolean | null
) {
  const key = `cold:send:${revision}`;
  if (positiveReply === null) {
    const verdict = verdictSchema.parse(await store.get(verdictKey(revision)));
    if (
      verdict.status !== 'pass' ||
      verdict.revision !== revision ||
      verdict.yes < verdict.passYes
    )
      throw new Error('No matching pass');
    return store.setIfAbsent(
      key,
      outcomeSchema.parse({
        revision,
        yes: verdict.yes,
        sentAt: at.toISOString(),
        positiveReply: null,
        resolvedAt: null,
      }),
      31536000
    );
  }
  const original = await store.get(key);
  const sent = outcomeSchema.parse(original);
  if (sent.revision !== revision || at.getTime() < Date.parse(sent.sentAt))
    throw new Error('Invalid send');
  if (sent.positiveReply !== null) return false;
  return store.compareAndSet(
    key,
    original,
    { ...sent, positiveReply, resolvedAt: at.toISOString() },
    31536000
  );
}
