import {
  assertReportDoesNotLeak,
  buildUnconfirmedReport,
  type ClassifiedSummerAnswer,
  classifySummerAnswer,
  decideHandoffAction,
  type HandoffAcceptanceRecord,
  type HandoffCandidate,
  type HandoffClaim,
  type HandoffDecision,
  type HandoffRetryDeps,
  type HandoffRetryState,
  type HandoffRunReceipt,
  type HandoffStopReason,
  MAX_SUMMER_ATTEMPTS,
  pacificDay,
  SUMMER_CALL_BUDGET_MS,
  type SummerHttpResult,
} from './handoff-retry';

export async function runCustomerVoiceHandoffRetry(
  deps: HandoffRetryDeps
): Promise<HandoffRunReceipt> {
  if (!deps.isProduction) {
    return {
      action: 'skipped',
      reason: 'not-production',
      summerCalls: 0,
      reportCalls: 0,
    };
  }
  const candidates = await deps.listCandidates();
  const due = candidates
    .map(candidate => ({
      candidate,
      decision: decideHandoffAction({
        now: deps.now,
        remainingMs: deps.remainingMs,
        candidate,
      }),
    }))
    .filter(
      (
        item
      ): item is {
        candidate: HandoffCandidate;
        decision: Exclude<HandoffDecision, { kind: 'skip' }>;
      } => item.decision.kind !== 'skip'
    )
    .sort((left, right) => {
      const byKind =
        (left.decision.kind === 'resend' ? 0 : 1) -
        (right.decision.kind === 'resend' ? 0 : 1);
      if (byKind !== 0) return byKind;
      return dueStamp(left.candidate).localeCompare(dueStamp(right.candidate));
    });
  const picked = due[0];
  if (!picked) {
    const blocked = candidates.some(candidate => {
      const decision = decideHandoffAction({
        now: deps.now,
        remainingMs: SUMMER_CALL_BUDGET_MS,
        candidate,
      });
      return decision.kind === 'resend' || decision.kind === 'report';
    });
    return {
      action: 'skipped',
      reason: blocked ? 'budget' : 'none-due',
      summerCalls: 0,
      reportCalls: 0,
    };
  }

  const claim: HandoffClaim = {
    token: deps.newToken(),
    purpose: picked.decision.kind,
    claimedAt: deps.now.toISOString(),
  };
  const claimed = await deps.claim(picked.candidate.id, claim);
  if (!claimed) {
    return {
      action: 'skipped',
      reason: 'claim-lost',
      id: picked.candidate.id,
      summerCalls: 0,
      reportCalls: 0,
    };
  }

  if (picked.decision.kind === 'resend') {
    return resendClaimed(deps, picked.candidate, claim);
  }
  return reportClaimed(deps, picked.candidate, claim, picked.decision.reason);
}

async function resendClaimed(
  deps: HandoffRetryDeps,
  candidate: HandoffCandidate,
  claim: HandoffClaim
): Promise<HandoffRunReceipt> {
  const retry = candidate.customerVoice.retry;
  if (!retry?.requestBody) {
    return reportClaimed(deps, candidate, claim, 'missing-body');
  }
  const started: HandoffRetryState = {
    ...retry,
    attempts: retry.attempts + 1,
    lastAttemptAt: deps.now.toISOString(),
    claim,
  };
  if (!(await deps.commit(candidate.id, claim.token, started))) {
    return {
      action: 'skipped',
      reason: 'claim-lost',
      id: candidate.id,
      summerCalls: 0,
      reportCalls: 0,
    };
  }
  let http: SummerHttpResult;
  try {
    http = await deps.sendToSummer(started.requestBody);
  } catch {
    http = { httpOk: false, httpStatus: 0, result: null };
  }
  const answer = classifySummerAnswer(http);
  if (answer.kind === 'accepted') {
    const accepted: HandoffRetryState = {
      ...started,
      acceptedStatus: answer.status,
      acceptedAt: deps.now.toISOString(),
      claim: null,
    };
    await deps.commit(
      candidate.id,
      claim.token,
      accepted,
      acceptanceRecord(answer, deps.now)
    );
    return {
      action: 'accepted',
      reason: answer.status,
      id: candidate.id,
      summerCalls: 1,
      reportCalls: 0,
    };
  }
  if (answer.kind === 'duplicate') {
    return reportClaimed(
      deps,
      candidate,
      claim,
      'duplicate',
      { ...started, stopReason: 'duplicate' },
      1
    );
  }
  const exhausted = started.attempts >= MAX_SUMMER_ATTEMPTS;
  if (exhausted) {
    return reportClaimed(
      deps,
      candidate,
      claim,
      'exhausted',
      { ...started, stopReason: 'exhausted' },
      1
    );
  }
  await deps.commit(candidate.id, claim.token, { ...started, claim: null });
  return {
    action: 'resent',
    reason: answer.reason,
    id: candidate.id,
    summerCalls: 1,
    reportCalls: 0,
  };
}

async function reportClaimed(
  deps: HandoffRetryDeps,
  candidate: HandoffCandidate,
  claim: HandoffClaim,
  reason: HandoffStopReason,
  retry = retryForReport(candidate, claim, reason, deps.now),
  summerCalls = 0
): Promise<HandoffRunReceipt> {
  const stopped: HandoffRetryState = { ...retry, stopReason: reason, claim };
  if (!(await deps.commit(candidate.id, claim.token, stopped))) {
    return {
      action: 'skipped',
      reason: 'claim-lost',
      id: candidate.id,
      summerCalls,
      reportCalls: 0,
    };
  }
  const report = buildUnconfirmedReport({
    id: candidate.id,
    channel: candidate.customerVoice.channel,
    urgent: candidate.customerVoice.urgent,
    reason,
    attempts: stopped.attempts,
    firstAttemptAt: stopped.firstAttemptAt,
  });
  try {
    assertReportDoesNotLeak(report, {
      message: candidate.message,
      replyTo: candidate.replyTo,
      requestBody: stopped.requestBody,
    });
  } catch {
    await leaveReportEligible(deps, candidate.id, claim.token, stopped);
    return {
      action: 'report-failed',
      reason: 'leaked',
      id: candidate.id,
      summerCalls,
      reportCalls: 0,
    };
  }
  try {
    await deps.reportUnconfirmed(report);
  } catch {
    await leaveReportEligible(deps, candidate.id, claim.token, stopped);
    return {
      action: 'report-failed',
      reason,
      id: candidate.id,
      summerCalls,
      reportCalls: 1,
    };
  }
  await deps.commit(candidate.id, claim.token, {
    ...stopped,
    claim: null,
    alert: {
      attempts: stopped.alert.attempts,
      sentAt: deps.now.toISOString(),
    },
  });
  return {
    action: 'reported',
    reason,
    id: candidate.id,
    summerCalls,
    reportCalls: 1,
  };
}

async function leaveReportEligible(
  deps: HandoffRetryDeps,
  id: string,
  token: string,
  stopped: HandoffRetryState
): Promise<void> {
  await deps.commit(id, token, {
    ...stopped,
    lastAttemptAt: deps.now.toISOString(),
    claim: null,
    alert: { attempts: stopped.alert.attempts + 1 },
  });
}

function dueStamp(candidate: HandoffCandidate): string {
  return candidate.customerVoice.retry?.lastAttemptAt ?? candidate.capturedAt;
}

function acceptanceRecord(
  answer: Extract<ClassifiedSummerAnswer, { kind: 'accepted' }>,
  at: Date
): HandoffAcceptanceRecord {
  const stages: HandoffAcceptanceRecord['stages'] = {
    summer_accepted: at.toISOString(),
  };
  if (answer.status === 'pinged' && answer.pingedAt) {
    stages.pinged = answer.pingedAt;
  } else if (answer.status === 'digested') {
    stages.digested = at.toISOString();
  }
  return {
    ...(answer.code ? { code: answer.code } : {}),
    ...(answer.delivery ? { delivery: answer.delivery } : {}),
    stages,
  };
}

function retryForReport(
  candidate: HandoffCandidate,
  claim: HandoffClaim,
  reason: HandoffStopReason,
  now: Date
): HandoffRetryState {
  if (candidate.customerVoice.retry) {
    return { ...candidate.customerVoice.retry, stopReason: reason, claim };
  }
  const captured = candidate.capturedAt || now.toISOString();
  return {
    firstAttemptAt: captured,
    pacificDay: pacificDay(new Date(captured)),
    attempts: 1,
    lastAttemptAt: captured,
    requestBody: '',
    stopReason: reason,
    claim,
    alert: { attempts: 0 },
  };
}
