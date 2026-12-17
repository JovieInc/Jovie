#!/usr/bin/env tsx

/**
 * Mine merch picks and artist feedback into proposed eval cases.
 *
 * Product lane `merch-graphic` (`apps/web/lib/merch/feedback-cases.ts`).
 * Reads recent merch generations, the option each artist picked, and what
 * they said about the designs afterwards in the same chat, then writes the
 * cases plus pick rates by lane, image model and garment colour. Read-only:
 * no database writes and no model calls.
 *
 * The output holds artist words, so it goes to a gitignored path and enters
 * the eval bank only through review, never straight from this script.
 *
 *   doppler run --project jovie-web --config dev -- \
 *     pnpm --filter @jovie/web exec tsx scripts/merch-feedback-mine.ts \
 *     [--days 30] [--out ../../.context/outputs/merch-feedback-cases.json]
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { and, asc, gte, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { chatMessages } from '@/lib/db/schema/chat';
import {
  merchDesignOptions,
  merchGenerationBatches,
} from '@/lib/db/schema/merch';
import {
  buildMerchFeedbackCases,
  type MerchFeedbackBatchRow,
  summarizeMerchPicks,
} from '@/lib/merch/feedback-cases';

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1]
    ? process.argv[index + 1]
    : fallback;
}

async function main(): Promise<void> {
  const days = Number(arg('days', '30'));
  if (!Number.isFinite(days) || days <= 0) {
    throw new Error('--days must be a positive number');
  }
  const out = resolve(
    process.cwd(),
    arg('out', '../../.context/outputs/merch-feedback-cases.json')
  );
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const batches = await db
    .select({
      id: merchGenerationBatches.id,
      createdAt: merchGenerationBatches.createdAt,
      chatConversationId: merchGenerationBatches.chatConversationId,
      selectedOptionId: merchGenerationBatches.selectedOptionId,
    })
    .from(merchGenerationBatches)
    .where(gte(merchGenerationBatches.createdAt, since))
    .orderBy(asc(merchGenerationBatches.createdAt));

  const batchIds = batches.map(batch => batch.id);
  const options = batchIds.length
    ? await db
        .select({
          id: merchDesignOptions.id,
          generationBatchId: merchDesignOptions.generationBatchId,
          optionNumber: merchDesignOptions.optionNumber,
          designLane: merchDesignOptions.designLane,
          designName: merchDesignOptions.designName,
          colorway: merchDesignOptions.colorway,
          learning: merchDesignOptions.learning,
          mockupUrls: merchDesignOptions.mockupUrls,
        })
        .from(merchDesignOptions)
        .where(inArray(merchDesignOptions.generationBatchId, batchIds))
    : [];

  const conversationIds = [
    ...new Set(
      batches
        .map(batch => batch.chatConversationId)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  const messages = conversationIds.length
    ? await db
        .select({
          conversationId: chatMessages.conversationId,
          role: chatMessages.role,
          content: chatMessages.content,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessages)
        .where(
          and(
            inArray(chatMessages.conversationId, conversationIds),
            gte(chatMessages.createdAt, since)
          )
        )
    : [];

  const rows: MerchFeedbackBatchRow[] = batches.map(batch => ({
    ...batch,
    options: options
      .filter(option => option.generationBatchId === batch.id)
      .map(option => ({
        id: option.id,
        optionNumber: option.optionNumber,
        designLane: option.designLane,
        designName: option.designName,
        colorway: option.colorway,
        learning: option.learning,
        previewUrl: option.mockupUrls[0] ?? null,
      })),
  }));

  const cases = buildMerchFeedbackCases(rows, messages);
  const summary = summarizeMerchPicks(cases);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(
    out,
    `${JSON.stringify({ generatedAt: new Date().toISOString(), days, summary, cases }, null, 2)}\n`
  );
  console.log(
    `${batches.length} generations, ${summary.picked} picked, ${summary.feedbackOnly} feedback only -> ${out}`
  );
}

main()
  .then(() => process.exit(0))
  .catch(error => {
    console.error(error);
    process.exit(1);
  });
