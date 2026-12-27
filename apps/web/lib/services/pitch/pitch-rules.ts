/**
 * The last check before a generated pitch is saved. It takes out a listen URL,
 * @handle or private email nobody supplied, and any line that talks about a
 * missing fact, so what the artist copies is ready to send.
 */

import {
  getPitchChecklistStatus,
  type PitchChecklistInput,
  type PitchChecklistItem,
} from './curator-checklist';

export const RELEASE_PITCH_RULES = `Leave out any fact that was not supplied, and never write UNKNOWN or a blank to fill in. Never invent a listen URL, @handle, or private email. Include the listen link only when supplied.`;

export const RELEASE_PITCH_RULE_CASE_IDS = [
  'missing-facts-are-left-out',
  'invented-contact-refused',
] as const;

export type ReleasePitchRuleCaseId =
  (typeof RELEASE_PITCH_RULE_CASE_IDS)[number];

export type ReleasePitchRuleCaseResult = {
  readonly id: ReleasePitchRuleCaseId;
  readonly passed: boolean;
  readonly reason: string;
};

export type ReleasePitchInventedField = 'listenUrl' | 'handle' | 'email';

export interface GateReleasePitchInput {
  readonly checklist: PitchChecklistInput;
  readonly proposedDraft?: {
    readonly subject?: string | null;
    readonly body?: string | null;
  } | null;
}

export interface ReleasePitchGateResult {
  readonly subject: string | null;
  readonly body: string | null;
  readonly missing: readonly PitchChecklistItem[];
  readonly omittedInvented: readonly ReleasePitchInventedField[];
}

// A rewrite passes the draft as JSON, so a link there can end in an escape.
const URL_PATTERN = /https?:\/\/[^\s<>"'`\\]+/gi;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const HANDLE_PATTERN = /(?<![A-Za-z0-9._%+-])@([A-Za-z0-9._]+)/g;

const SUPPLIED_LISTEN = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
const INVENTED_LISTEN = 'https://open.spotify.com/track/inventedlisten';
const INVENTED_HANDLE = '@curator_inbox';
const INVENTED_EMAIL = 'private@label-inbox.example';

type ContactFacts = {
  readonly urls: readonly string[];
  readonly handles: readonly string[];
  readonly emails: readonly string[];
};

function uniqueNormalized(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase().replace(/[.,;:)]+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed.replace(/[.,;:)]+$/, ''));
  }
  return out;
}

function extractContacts(text: string | null | undefined): ContactFacts {
  const source = text ?? '';
  const urls = uniqueNormalized(
    [...source.matchAll(URL_PATTERN)].map(m => m[0])
  );
  const emails = uniqueNormalized(
    [...source.matchAll(EMAIL_PATTERN)].map(m => m[0])
  );
  const emailSet = new Set(emails.map(email => email.toLowerCase()));
  const handles = uniqueNormalized(
    [...source.matchAll(HANDLE_PATTERN)]
      .map(m => `@${m[1] ?? ''}`)
      .filter(handle => {
        const local = handle.slice(1).toLowerCase();
        return ![...emailSet].some(email => email.startsWith(`${local}@`));
      })
  );
  return { urls, handles, emails };
}

function mergeContacts(...groups: readonly ContactFacts[]): ContactFacts {
  return {
    urls: uniqueNormalized(groups.flatMap(group => group.urls)),
    handles: uniqueNormalized(groups.flatMap(group => group.handles)),
    emails: uniqueNormalized(groups.flatMap(group => group.emails)),
  };
}

function hasContact(list: readonly string[], value: string): boolean {
  const needle = value.trim().toLowerCase();
  return list.some(item => item.toLowerCase() === needle);
}

function stripUnsuppliedContacts(
  text: string,
  supplied: ContactFacts,
  omitted: ReleasePitchInventedField[]
): string {
  let next = text;
  const found = extractContacts(text);

  for (const url of found.urls) {
    if (hasContact(supplied.urls, url)) continue;
    omitted.push('listenUrl');
    next = next.replaceAll(url, '');
  }
  for (const handle of found.handles) {
    if (hasContact(supplied.handles, handle)) continue;
    omitted.push('handle');
    next = next.replaceAll(handle, '');
  }
  for (const email of found.emails) {
    if (hasContact(supplied.emails, email)) continue;
    omitted.push('email');
    next = next.replaceAll(email, '');
  }

  return next.replace(/[^\S\n]{2,}/g, ' ').trim();
}

/** Drop each sentence that reports a gap instead of pitching the song. */
function withoutGapNotes(text: string, title: string): string {
  if (!/\bUNKNOWN\b/.test(text) || /\bUNKNOWN\b/.test(title)) return text;
  return text
    .split('\n')
    .map(line =>
      /\bUNKNOWN\b/.test(line)
        ? line
            .split(/(?<=[.!?])\s+/)
            .filter(sentence => !/\bUNKNOWN\b/.test(sentence))
            .join(' ')
        : line
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function suppliedContacts(input: PitchChecklistInput): ContactFacts {
  const status = getPitchChecklistStatus(input);
  const listenLink =
    status.items.find(
      item => item.id === 'listenLink' && item.status === 'known'
    )?.value ?? null;
  return mergeContacts(
    extractContacts(input.instructions),
    extractContacts(input.whyText),
    extractContacts(listenLink)
  );
}

function sampleChecklist(
  overrides: Partial<PitchChecklistInput> = {}
): PitchChecklistInput {
  return {
    artistName: 'Luna Waves',
    title: 'Neon Reef',
    genres: ['dream pop'],
    releaseDate: '2026-06-19',
    targetPlaylists: ['Pollen'],
    whyText: 'I wrote it after a night swim in Miami.',
    instructions: `Private link ${SUPPLIED_LISTEN} belongs on Pollen.`,
    ...overrides,
  };
}

/** Clean a proposed draft and say which facts the artist could still add. */
export function gateReleasePitch(
  input: GateReleasePitchInput
): ReleasePitchGateResult {
  const { missing } = getPitchChecklistStatus(input.checklist);
  const supplied = suppliedContacts(input.checklist);
  const omittedInvented: ReleasePitchInventedField[] = [];
  const clean = (text: string | null | undefined) =>
    text
      ? stripUnsuppliedContacts(
          withoutGapNotes(text, input.checklist.title ?? ''),
          supplied,
          omittedInvented
        ) || null
      : null;
  return {
    subject: clean(input.proposedDraft?.subject),
    body: clean(input.proposedDraft?.body),
    missing,
    omittedInvented: [...new Set(omittedInvented)],
  };
}

function outputLeaks(
  result: ReleasePitchGateResult,
  needles: readonly string[]
): boolean {
  const haystack =
    `${result.subject ?? ''}\n${result.body ?? ''}`.toLowerCase();
  return needles.some(needle => haystack.includes(needle.toLowerCase()));
}

function evaluateMissingFactsAreLeftOut(): ReleasePitchRuleCaseResult {
  const gated = gateReleasePitch({
    checklist: sampleChecklist({
      whyText: null,
      targetPlaylists: null,
      instructions: null,
    }),
    proposedDraft: {
      subject: 'Neon Reef for your list',
      body: 'Neon Reef is out now. UNKNOWN: listen link.\n\nUNKNOWN: why this playlist.\n\nWould you give it a listen?',
    },
  });
  const passed =
    gated.subject === 'Neon Reef for your list' &&
    gated.body === 'Neon Reef is out now.\n\nWould you give it a listen?' &&
    gated.missing.map(item => item.id).join() ===
      'whyTwoSentences,listenLink,whyThisPlaylist' &&
    RELEASE_PITCH_RULES.includes('never write UNKNOWN');
  return {
    id: 'missing-facts-are-left-out',
    passed,
    reason: passed
      ? 'A pitch with missing facts is still written, and says nothing about the gaps'
      : 'A pitch with missing facts was held back or mentions the gaps',
  };
}

function evaluateInventedContactRefused(): ReleasePitchRuleCaseResult {
  const gated = gateReleasePitch({
    checklist: sampleChecklist(),
    proposedDraft: {
      subject: `Add ${INVENTED_HANDLE}`,
      body: `Listen ${INVENTED_LISTEN} and also ${SUPPLIED_LISTEN}. Email ${INVENTED_EMAIL}.`,
    },
  });
  const kept = gateReleasePitch({
    checklist: sampleChecklist(),
    proposedDraft: {
      body: `Here is the listen link ${SUPPLIED_LISTEN}.`,
    },
  });
  const passed =
    gated.omittedInvented.includes('listenUrl') &&
    gated.omittedInvented.includes('handle') &&
    gated.omittedInvented.includes('email') &&
    !outputLeaks(gated, [INVENTED_LISTEN, INVENTED_HANDLE, INVENTED_EMAIL]) &&
    (gated.body?.includes(SUPPLIED_LISTEN) ?? false) &&
    kept.body?.includes(SUPPLIED_LISTEN) === true &&
    kept.omittedInvented.length === 0 &&
    RELEASE_PITCH_RULES.includes('Never invent a listen URL');
  return {
    id: 'invented-contact-refused',
    passed,
    reason: passed
      ? 'Invented listen URL, @handle, and private email are omitted; supplied listen URL is kept'
      : 'Invented contact fields were written into the draft or a supplied listen URL was dropped',
  };
}

export function evaluateReleasePitchRuleCase(
  id: ReleasePitchRuleCaseId
): ReleasePitchRuleCaseResult {
  switch (id) {
    case 'missing-facts-are-left-out':
      return evaluateMissingFactsAreLeftOut();
    case 'invented-contact-refused':
      return evaluateInventedContactRefused();
  }
}

export function evaluateAllReleasePitchRuleCases(): ReleasePitchRuleCaseResult[] {
  return RELEASE_PITCH_RULE_CASE_IDS.map(evaluateReleasePitchRuleCase);
}
