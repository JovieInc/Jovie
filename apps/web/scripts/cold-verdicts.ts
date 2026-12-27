import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import {
  calibratePassYes,
  OUTREACH_POLICY,
  type OutreachOutcome,
  resolveSimulatorRoster,
} from '@jovie/copy';
import { evaluateOutboundHistoryRecord } from '@/lib/outbound/approval';
import {
  outcomeSchema,
  recordColdOutcome,
  simulateColdJob,
} from '@/lib/outbound/cold/simulation';
import { loadOutboundLead } from '@/lib/outbound/detail.server';
import {
  outboundTargetFromLead,
  readOutboundLedger,
} from '@/lib/outbound/ledger.server';
import { pendingColdJobs } from '@/lib/outbound/queue.server';
import { postgresRecordBackend } from '@/lib/ovie/mcp/postgres-backend';
import { routedTransport } from '../../../packages/copy/transport';

const store = postgresRecordBackend();

async function calibration() {
  if (!store.listRecords) throw new Error('No outcome ledger');
  const outcomes: OutreachOutcome[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await store.listRecords('cold:send:', after, 100);
    for (const row of page) {
      const sent = outcomeSchema.parse(row.value);
      if (sent.positiveReply !== null)
        outcomes.push({
          positiveReply: sent.positiveReply,
          simulatedYesRate: sent.yes / OUTREACH_POLICY.samples,
        });
    }
    if (page.length < 100) break;
    after = page.at(-1)?.key;
  }
  const key = 'cold:threshold';
  const bar = calibratePassYes(
    outcomes,
    (await store.get(key)) === OUTREACH_POLICY.samples
      ? OUTREACH_POLICY.samples
      : OUTREACH_POLICY.passYes
  );
  if (bar.tightened) await store.set(key, bar.passYes);
  return bar;
}

async function main([mode, revision, timestamp, leadId]: string[]) {
  if (mode === 'help') {
    console.log(
      'once | watch | sent REVISION ISO_TIME LEAD_ID | positive|negative REVISION ISO_TIME'
    );
    return;
  }
  if (mode === 'watch' || mode === 'once') {
    const transport = routedTransport();
    const models = resolveSimulatorRoster(
      JSON.parse(
        readFileSync(
          new URL('../../../ops/registry/capacity.json', import.meta.url),
          'utf8'
        )
      ).modelFamilies,
      ['anthropic:sonnet', 'openai:sol']
    );
    do {
      const jobs = await pendingColdJobs();
      if (jobs.length) {
        const { passYes } = await calibration();
        for (const job of jobs) {
          try {
            await simulateColdJob(job, store, transport, models, passYes);
          } catch {
            console.error('Cold verdict unavailable; revision held');
            if (mode === 'once') process.exitCode = 1;
          }
        }
      }
      if (mode === 'once') return;
      await delay(300_000);
    } while (true);
  }
  const at = new Date(timestamp);
  if (
    !/^[a-f0-9]{64}$/u.test(revision) ||
    !Number.isFinite(at.getTime()) ||
    at.getTime() > Date.now()
  )
    throw new Error('Invalid receipt');
  if (mode === 'sent') {
    const lead = await loadOutboundLead(leadId);
    if (!lead) throw new Error('Unknown lead');
    const ledger = await readOutboundLedger([leadId]);
    const permission = evaluateOutboundHistoryRecord({
      target: outboundTargetFromLead(lead),
      channel: 'email',
      rows: ledger.get(leadId) ?? [],
    });
    if (
      !permission.historyRecordAllowed ||
      permission.copy.revision !== revision
    )
      throw new Error('Unapproved revision');
  } else if (mode !== 'positive' && mode !== 'negative')
    throw new Error('Unknown outcome');
  await recordColdOutcome(
    store,
    revision,
    at,
    mode === 'sent' ? null : mode === 'positive'
  );
  console.log(await calibration());
}

main(process.argv.slice(2)).catch(() => {
  console.error(
    'Cold ledger operation failed. Use once | watch | sent REVISION ISO_TIME LEAD_ID | positive|negative REVISION ISO_TIME'
  );
  process.exitCode = 1;
});
