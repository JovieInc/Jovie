import { z } from 'zod';
import { validateSocialLinkUrl } from '@/lib/utils/url-validation';

export const SPENDING = {
  site: 'Paid website',
  merch: 'Vinyl or merchandise for sale',
  paidTool: 'Paid link tool',
  promotion: 'Paid promotion',
  tickets: 'Own ticketed show',
};
export const MOMENTUM = {
  press: 'Two outlets wrote about the artist',
  showcase: 'Radio, showcase or festival',
  releases: 'Two releases this year',
  announced: 'Next release announced',
  dates: 'Dates ahead',
};
export const PICKS = [
  'Song test',
  'Los Angeles list',
  'Playlist',
  'Friday song',
] as const;

const factKey = z.enum(
  Object.keys({ ...SPENDING, ...MOMENTUM }) as [
    keyof typeof SPENDING | keyof typeof MOMENTUM,
    ...(keyof typeof SPENDING | keyof typeof MOMENTUM)[],
  ]
);
const source = z.strictObject({
  url: z
    .string()
    .trim()
    .max(2048)
    .refine(value => {
      if (!validateSocialLinkUrl(value).valid || !URL.canParse(value))
        return false;
      const url = new URL(value);
      return (
        ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        url.hostname.includes('.') &&
        !url.hostname.endsWith('.')
      );
    }),
  date: z.iso.date(),
  status: z.enum(['confirmed', 'dead', 'unknown']),
});
const fact = z.strictObject({ key: factKey, source });
const answer = z.enum(['yes', 'no', 'unknown']);
const checks = z.strictObject({
  adult: answer,
  proof: source.nullable(),
  unrepresented: answer,
  unrelated: answer,
  address: answer,
});
const pick = z.strictObject({ purpose: z.enum(PICKS), endsOn: z.iso.date() });
const score = z.strictObject({
  spending: z.number().int().min(0).max(5),
  momentum: z.number().int().min(0).max(5),
});
const draft = z.strictObject({
  text: z.string().trim().min(1).max(2000),
  at: z.iso.datetime(),
  score,
});
export const scoutReview = z.strictObject({
  revision: z.number().int().nonnegative(),
  facts: z.array(fact).max(10),
  checks,
  pick: pick.nullable(),
  lastDraft: draft.nullable(),
  excluded: z.boolean(),
});
export const scoutCommand = z.strictObject({
  leadId: z.uuid(),
  identity: z.string().length(64),
  revision: scoutReview.shape.revision,
  action: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('fact'), fact }),
    z.strictObject({ type: z.literal('checks'), checks }),
    z.strictObject({ type: z.literal('pick'), pick }),
    z.strictObject({ type: z.literal('draft'), text: draft.shape.text }),
    z.strictObject({ type: z.literal('exclude'), excluded: z.boolean() }),
  ]),
});
export type ScoutReview = z.infer<typeof scoutReview>;
export type ScoutCommand = z.infer<typeof scoutCommand>;
export type ScoutFact = z.infer<typeof fact>;
export type ScoutSource = z.infer<typeof source>;
export type ScoutHolds = {
  represented: boolean;
  relationship: boolean;
  badAddress: boolean;
};
export type ScoutRow = ScoutReview & {
  leadId: string;
  identity: string;
  contactEmail: string | null;
  holds: ScoutHolds;
  today: string;
};

export function emptyReview(): ScoutReview {
  return {
    revision: 0,
    facts: [],
    pick: null,
    lastDraft: null,
    excluded: false,
    checks: {
      adult: 'unknown',
      proof: null,
      unrepresented: 'unknown',
      unrelated: 'unknown',
      address: 'unknown',
    },
  };
}

function confirmed(proof: ScoutSource | null, today: string) {
  return proof?.status === 'confirmed' && proof.date <= today;
}

export function scoutScore(facts: ScoutFact[], today: string) {
  const credited = new Set(
    facts
      .filter(
        item =>
          confirmed(item.source, today) &&
          (item.key !== 'releases' ||
            item.source.date.slice(0, 4) === today.slice(0, 4))
      )
      .map(item => item.key)
  );
  let spending = 0;
  let momentum = 0;
  for (const key of credited) {
    if (Object.hasOwn(SPENDING, key)) spending++;
    if (Object.hasOwn(MOMENTUM, key)) momentum++;
  }
  return { spending, momentum };
}

export function pickHold(current: ScoutReview['pick'], today: string) {
  if (!current) return null;
  const through = new Date(Date.parse(current.endsOn) + 30 * 86400000)
    .toISOString()
    .slice(0, 10);
  return today <= through
    ? `Picked for ${current.purpose} through ${through} (UTC).`
    : null;
}

export function draftBlocks(
  review: ScoutReview,
  holds: ScoutHolds,
  today: string
) {
  const c = review.checks;
  return [
    c.adult !== 'yes' || !confirmed(c.proof, today),
    c.unrepresented !== 'yes' || holds.represented,
    c.unrelated !== 'yes' || holds.relationship,
    c.address !== 'yes' || holds.badAddress,
  ];
}

export function applyScoutAction(
  review: ScoutReview,
  command: ScoutCommand,
  holds: ScoutHolds,
  now: Date
): ScoutReview | { error: string } {
  const at = now.toISOString();
  const today = at.slice(0, 10);
  const { action } = command;
  if (action.type === 'pick') {
    const reason = pickHold(review.pick, today);
    if (reason) return { error: reason };
  }
  if (review.revision !== command.revision)
    return { error: 'This review changed. Reload before continuing.' };
  if (review.excluded && action.type !== 'exclude')
    return { error: 'This artist is left out.' };
  const next = { ...review, revision: review.revision + 1 };
  switch (action.type) {
    case 'fact':
      if (action.fact.source.date > today)
        return { error: 'Use an observation date no later than today.' };
      next.facts = [
        ...review.facts.filter(f => f.key !== action.fact.key),
        action.fact,
      ];
      break;
    case 'checks':
      if (action.checks.proof && action.checks.proof.date > today)
        return { error: 'Use a proof date no later than today.' };
      next.checks = action.checks;
      break;
    case 'pick':
      if (action.pick.endsOn < today)
        return { error: 'The test must end today or later.' };
      next.pick = action.pick;
      break;
    case 'draft':
      if (draftBlocks(review, holds, today).some(Boolean))
        return { error: 'All four checks must pass before drafting.' };
      next.lastDraft = {
        at,
        text: action.text,
        score: scoutScore(review.facts, today),
      };
      break;
    case 'exclude':
      next.excluded = action.excluded;
      break;
  }
  return next;
}
