export type Tenant =
  | { kind: 'company'; id: 'jovie' }
  | { kind: 'creator'; profileId: string };

export type ChannelKind =
  | 'owned'
  | 'referral'
  | 'outbound'
  | 'organic-search'
  | 'social'
  | 'email'
  | 'ads-retargeting'
  | 'ads-prospecting';

export type Rung = 0 | 1 | 2 | 3 | 4;

type Stage =
  | 'visit'
  | 'claim-start'
  | 'waitlist-join'
  | 'admitted'
  | 'sign-in'
  | 'claimed'
  | 'checkout'
  | 'paid';

export interface ChannelSpec {
  id: string;
  status: 'draft' | 'pilot' | 'live' | 'paused' | 'killed';
  owner: string;
  channel: string;
  utmSource: string;
  utmMedium: string;
  trigger: string;
  purpose: string;
  metrics: { signups: Stage; activated: Stage; paid: Stage };
  guardrail: { metric: string; threshold: number };
  spendCapUsd: number;
  outbound: boolean;
  expectedEventWindowHours: number;
  killSwitch: string;
  spec?: string;
  startedAt?: string;
  approval?: { by: 'tim'; at: string };
  kind: ChannelKind;
  /** USD spent during the ledger slice. */
  cashSpend: number;
  rung: Rung;
}
