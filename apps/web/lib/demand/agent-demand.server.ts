import 'server-only';

import { and, asc, gt, lt } from 'drizzle-orm';
import { db } from '@/lib/db';
import { ovieOperatingKv } from '@/lib/db/schema/ovie';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import {
  type AgentDemandReceipt,
  buildAgentDemandReceipt,
  DEMAND_RECEIPT_PREFIX,
  type DemandAnswer,
} from './agent-demand';
import { buildDemandMap } from './demand-map';

export async function recordAgentDemand(
  request: Request,
  surface: 'agent-api' | 'mcp',
  tool: string,
  args: unknown,
  startedAt: number,
  supported: boolean,
  answer: DemandAnswer,
  result: string
) {
  try {
    const receipt = buildAgentDemandReceipt({
      headers: request.headers,
      surface,
      tool,
      args,
      startedAt,
      supported,
      answer,
      result,
      secret: env.BETTER_AUTH_SECRET,
    });
    await db.insert(ovieOperatingKv).values({
      key: `${DEMAND_RECEIPT_PREFIX}${receipt.signal.observedAt}:${receipt.receiptId}`,
      value: receipt,
    });
  } catch {
    // Keep the original tool response and avoid leaking SQL parameters or payloads.
    await captureError(
      'Agent demand receipt write failed',
      new Error('Demand persistence failed')
    );
  }
}

export function classifyAgentDemandResult(result: object): {
  answer: DemandAnswer;
  result: string;
} {
  const status = 'status' in result ? result.status : undefined;
  const results =
    'results' in result && Array.isArray(result.results)
      ? result.results
      : undefined;
  if (status === 'no_match' || results?.length === 0)
    return { answer: 'none', result: 'no-match' };
  if ('error' in result || status === 'error' || status === 'upstream_error')
    return { answer: 'none', result: 'failed' };
  if (status === 'draft_needs_input')
    return { answer: 'partial', result: 'input-required' };
  if (
    status === 'ambiguous' ||
    status === 'ambiguous_artist' ||
    results?.some(row => row?.metadata?.identity === 'candidate')
  ) {
    return { answer: 'partial', result: 'selection-required' };
  }
  return { answer: 'full', result: 'answered' };
}

const PAGE_SIZE = 250;

export async function readAgentDemand(cursor: string | null) {
  if (
    cursor &&
    !/^agent-demand:v1:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z:[\da-f-]{36}$/.test(
      cursor
    )
  )
    return null;
  const rows = await db
    .select({ key: ovieOperatingKv.key, value: ovieOperatingKv.value })
    .from(ovieOperatingKv)
    .where(
      and(
        gt(ovieOperatingKv.key, cursor ?? DEMAND_RECEIPT_PREFIX),
        lt(ovieOperatingKv.key, 'agent-demand:v1;')
      )
    )
    .orderBy(asc(ovieOperatingKv.key))
    .limit(PAGE_SIZE + 1);
  const page = rows.slice(0, PAGE_SIZE);
  const receipts = page.map(row => row.value as AgentDemandReceipt);
  const durations = receipts
    .map(receipt => receipt.elapsedMs)
    .sort((a, b) => a - b);
  const quantile = (p: number) =>
    durations[Math.ceil(durations.length * p) - 1] ?? null;
  const stageEvents = receipts.flatMap(receipt => {
    const observedAt = receipt.signal.observedAt;
    const answeredAt = new Date(
      Date.parse(observedAt) + receipt.elapsedMs
    ).toISOString();
    const event = {
      schema: 'jovie-stage-event/v1',
      entityType: 'agent-demand',
      entityId: receipt.receiptId,
      actor: null,
      sourceReceipt: receipt.receiptId,
    };
    return [
      {
        ...event,
        stage: 'request-observed',
        enteredAt: observedAt,
        exitedAt: answeredAt,
        outcome: 'advanced',
      },
      {
        ...event,
        stage: 'answer-observed',
        enteredAt: answeredAt,
        exitedAt: null,
        outcome: 'completed',
      },
    ];
  });
  return {
    receipts,
    stageEvents,
    // Cluster identities are stable across pages. Consumers can merge receipts
    // across cursor pages before calculating whole-window independent counts.
    clusters: buildDemandMap(receipts.map(receipt => receipt.signal)).map(
      cluster => ({
        ...cluster,
        receiptCount: receipts.filter(
          receipt => receipt.clusterKey === cluster.key
        ).length,
      })
    ),
    artistProfileObservations: receipts
      .filter(
        receipt =>
          receipt.publicArtistId !== undefined &&
          receipt.signal.provenance.kind === 'external-organic'
      )
      .map(({ signal, receiptId, answer, publicArtistId }) => ({
        receiptId,
        publicArtistId,
        entity: signal.entity,
        capability: signal.capability,
        observedAt: signal.observedAt,
        answer,
      })),
    timing: {
      n: durations.length,
      p50Ms: quantile(0.5),
      p95Ms: quantile(0.95),
    },
    nextCursor: rows.length > PAGE_SIZE ? (page.at(-1)?.key ?? null) : null,
  };
}
