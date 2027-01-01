import 'server-only';

import { sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { feedbackItems } from '@/lib/db/schema/feedback';
import type { UrgentReason } from './classify';

export const CUSTOMER_VOICE_CHANNELS = [
  'email',
  'chat',
  'feedback',
  'waitlist_reply',
  'review',
  'sms',
] as const;
export type CustomerVoiceChannel = (typeof CUSTOMER_VOICE_CHANNELS)[number];

/** Rows created here; existing feedback rows keep their own source. */
export const CUSTOMER_VOICE_SOURCE_PREFIX = 'customer_voice_';

export type CustomerVoiceStage =
  | 'received'
  | 'captured'
  | 'summer_accepted'
  | 'pinged'
  | 'digested'
  | 'dashboard'
  | 'approved'
  | 'sent'
  | 'support_reminded';

export type CustomerVoiceContext = {
  readonly channel: CustomerVoiceChannel;
  /** Where an approved reply goes. Null when the sender cannot be reached. */
  readonly replyTo: string | null;
  readonly replySubject: string | null;
  readonly inReplyTo: string | null;
  readonly urgent: boolean;
  readonly urgentReasons: readonly UrgentReason[];
  /** `sms` texts Tim; `ovie-dashboard` is Ovie + dashboard with a draft reply. */
  readonly founderText: 'sms' | 'ovie-dashboard';
  readonly test: boolean;
  readonly code?: string;
  readonly delivery?: string;
  readonly supportMailbox?: true;
  readonly supportAutomated?: true;
  readonly stages: Partial<Record<CustomerVoiceStage, string>>;
};

export async function writeCustomerVoiceContext(
  id: string,
  patch: Partial<CustomerVoiceContext>,
  stage?: CustomerVoiceStage,
  at: Date = new Date()
): Promise<void> {
  const { stages: patchStages, ...rest } = patch;
  const stages = {
    ...(patchStages ?? {}),
    ...(stage ? { [stage]: at.toISOString() } : {}),
  };
  // jsonb deep merge on the customerVoice key; first write of a stage wins.
  await db
    .update(feedbackItems)
    .set({
      context: drizzleSql`jsonb_set(
        ${feedbackItems.context},
        '{customerVoice}',
        (coalesce(${feedbackItems.context}->'customerVoice', '{}'::jsonb) || ${JSON.stringify(rest)}::jsonb)
          || jsonb_build_object('stages', ${JSON.stringify(stages)}::jsonb || coalesce(${feedbackItems.context}->'customerVoice'->'stages', '{}'::jsonb)),
        true
      )`,
      updatedAt: at,
    })
    .where(eq(feedbackItems.id, id));
}

export async function recordCustomerVoiceStage(
  id: string,
  stage: CustomerVoiceStage,
  patch: Partial<CustomerVoiceContext> = {},
  at: Date = new Date()
): Promise<void> {
  await writeCustomerVoiceContext(id, patch, stage, at);
}
