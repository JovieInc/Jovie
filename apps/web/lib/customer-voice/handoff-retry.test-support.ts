import {
  beginHandoffAttempt,
  CLAIM_LEASE_MS,
  type HandoffAcceptanceRecord,
  type HandoffCandidate,
  type HandoffClaim,
  type HandoffRetryState,
  type SummerHttpResult,
  type UnconfirmedAlertEmail,
  type UnconfirmedAlertResult,
} from './handoff-retry';

export const MESSAGE = 'SECRET-MESSAGE-BODY do not alert this';
export const ADDRESS = 'secret-sender@example.com';
export const BODY = JSON.stringify({
  schema: 'jovie.customer-voice/v1',
  id: 'row-1',
  text: MESSAGE,
});

export function state(at: Date, attempts = 1): HandoffRetryState {
  return { ...beginHandoffAttempt(at, BODY), attempts };
}

export function candidate(
  overrides: Partial<HandoffCandidate> & {
    readonly voice?: Partial<HandoffCandidate['customerVoice']>;
  } = {}
): HandoffCandidate {
  const { voice, ...rest } = overrides;
  return {
    id: 'row-1',
    source: 'customer_voice_chat',
    message: MESSAGE,
    replyTo: ADDRESS,
    capturedAt: '2026-12-22T18:00:00.000Z',
    ...rest,
    customerVoice: {
      handoffEligible: true,
      test: false,
      channel: 'chat',
      urgent: true,
      retry: state(new Date('2026-12-22T18:00:00.000Z')),
      ...voice,
    },
  };
}

export function harness(initial: readonly HandoffCandidate[]) {
  const rows = structuredClone(initial) as HandoffCandidate[];
  const calls = {
    list: 0,
    claim: 0,
    summer: 0,
    alert: 0,
    bodies: [] as string[],
    emails: [] as UnconfirmedAlertEmail[],
  };
  const acceptances: HandoffAcceptanceRecord[] = [];
  let summerImpl = async (): Promise<SummerHttpResult> => ({
    httpOk: false,
    httpStatus: 500,
    result: null,
  });
  let alertImpl = async (): Promise<UnconfirmedAlertResult> => ({
    success: true,
    messageId: 'alert-1',
  });
  let hold: Promise<void> | null = null;
  let started: (() => void) | null = null;

  function row(id: string): HandoffCandidate {
    const found = rows.find(item => item.id === id);
    if (!found) throw new Error(`missing ${id}`);
    return found;
  }

  function writeRetry(id: string, retry: HandoffRetryState): HandoffCandidate {
    const index = rows.findIndex(item => item.id === id);
    const current = rows[index];
    if (!current) throw new Error(`missing ${id}`);
    const next: HandoffCandidate = {
      ...current,
      customerVoice: { ...current.customerVoice, retry },
    };
    rows[index] = next;
    return next;
  }

  return {
    calls,
    rows,
    acceptances,
    setSummer(impl: () => Promise<SummerHttpResult>) {
      summerImpl = impl;
    },
    setAlert(impl: () => Promise<UnconfirmedAlertResult>) {
      alertImpl = impl;
    },
    holdNextSummer() {
      let release!: () => void;
      let mark!: () => void;
      hold = new Promise(resolve => {
        release = resolve;
      });
      const ready = new Promise<void>(resolve => {
        mark = resolve;
      });
      started = mark;
      return { ready, release };
    },
    deps(now: Date, remainingMs = 60_000, isProduction = true) {
      return {
        now,
        remainingMs,
        isProduction,
        newToken: () => `claim-${calls.claim + 1}`,
        listCandidates: async () => {
          calls.list += 1;
          return structuredClone(rows);
        },
        claim: async (id: string, claim: HandoffClaim) => {
          calls.claim += 1;
          const current = row(id);
          const existing = current.customerVoice.retry?.claim;
          if (existing) {
            const age =
              Date.parse(claim.claimedAt) - Date.parse(existing.claimedAt);
            if (age >= 0 && age < CLAIM_LEASE_MS) return null;
          }
          const retry = current.customerVoice.retry
            ? { ...current.customerVoice.retry, claim }
            : { ...beginHandoffAttempt(now, ''), requestBody: '', claim };
          return structuredClone(writeRetry(id, retry));
        },
        commit: async (
          id: string,
          token: string,
          retry: HandoffRetryState,
          acceptance?: HandoffAcceptanceRecord
        ) => {
          const current = row(id);
          if (current.customerVoice.retry?.claim?.token !== token) return false;
          writeRetry(id, retry);
          if (acceptance) acceptances.push(acceptance);
          return true;
        },
        sendToSummer: async (body: string) => {
          calls.summer += 1;
          calls.bodies.push(body);
          const mark = started;
          const gate = hold;
          started = null;
          hold = null;
          mark?.();
          if (gate) await gate;
          return summerImpl();
        },
        sendAlert: async (email: UnconfirmedAlertEmail) => {
          calls.alert += 1;
          calls.emails.push(email);
          return alertImpl();
        },
      };
    },
  };
}
