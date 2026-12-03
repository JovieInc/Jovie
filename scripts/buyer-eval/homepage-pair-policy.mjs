// Homepage buyer pair: the promotion policy and how samples become a verdict.
//
// Pure code, no I/O: the pair prompt's answer schema, parsing one sample back
// to base/head, the A/B order plan, per-persona summaries and decidePair, the
// rule that promotes, rejects or holds. homepage-pair.mjs runs the judge.

import { OBJECTION_CATEGORIES } from './rubric.mjs';

/**
 * @typedef {object} PairPolicy
 * @property {string} version
 * @property {number} samplesPerPersona
 * @property {number} minCoherentPerPersona
 * @property {number} minDelta
 * @property {number} minPersonasAgreeing
 * @property {number} blockerVotes
 * @property {number} controlMaxP
 * @property {number} maxUsd
 * @property {number} concurrency
 * @property {number} maxTextChars
 */

/**
 * Promotion policy, versioned in code. Changing it is a reviewed PR.
 * @type {Readonly<PairPolicy>}
 */
export const PAIR_POLICY = Object.freeze({
  version: 'homepage-pair-v1',
  samplesPerPersona: 4,
  minCoherentPerPersona: 3,
  /** Mean p(start) shift across ICP personas that counts as a real change. */
  minDelta: 0.03,
  /** ICP personas whose own samples must agree with the direction. */
  minPersonasAgreeing: 3,
  /** Samples that must name the same new blocker before it rejects. */
  blockerVotes: 2,
  /** The off-ICP control persona must stay below this on the challenger. */
  controlMaxP: 0.35,
  maxUsd: 0.25,
  concurrency: 3,
  maxTextChars: 3000,
});

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = x => Math.round(x * 1000) / 1000;

const sideSchema = {
  type: 'object',
  properties: {
    pStart: { type: 'number', minimum: 0, maximum: 1 },
    objections: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          category: { type: 'string', enum: [...OBJECTION_CATEGORIES] },
          severity: { type: 'string', enum: ['blocker', 'major', 'minor'] },
        },
        required: ['text', 'category', 'severity'],
      },
    },
  },
  required: ['pStart', 'objections'],
};

export const PAIR_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    pageA: sideSchema,
    pageB: sideSchema,
    prefer: { type: 'string', enum: ['A', 'B', 'tie'] },
    reason: { type: 'string' },
  },
  required: ['pageA', 'pageB', 'prefer', 'reason'],
});

function parseSide(raw, label) {
  const p = Number(raw?.pStart);
  if (!Number.isFinite(p) || p < 0 || p > 1)
    throw new Error(`${label}.pStart out of range`);
  if (!Array.isArray(raw?.objections))
    throw new Error(`${label}.objections missing`);
  const objections = raw.objections.map(o => {
    if (!OBJECTION_CATEGORIES.includes(o?.category))
      throw new Error(`${label} objection category ${o?.category}`);
    if (!['blocker', 'major', 'minor'].includes(o?.severity))
      throw new Error(`${label} objection severity ${o?.severity}`);
    return {
      text: String(o.text ?? '').slice(0, 240),
      category: o.category,
      severity: o.severity,
    };
  });
  return { p, objections };
}

/**
 * Map one answer back to base/head. `headIs` says which letter the head
 * (challenger) page had in this sample. Throws on malformed output so a
 * broken judge can never read as a win.
 */
export function parsePairSample(raw, headIs) {
  if (headIs !== 'A' && headIs !== 'B')
    throw new Error('headIs must be A or B');
  const a = parseSide(raw?.pageA, 'pageA');
  const b = parseSide(raw?.pageB, 'pageB');
  if (!['A', 'B', 'tie'].includes(raw?.prefer))
    throw new Error('prefer missing');
  const [head, base] = headIs === 'A' ? [a, b] : [b, a];
  const prefer =
    raw.prefer === 'tie' ? 'tie' : raw.prefer === headIs ? 'head' : 'base';
  return {
    headIs,
    pBase: base.p,
    pHead: head.p,
    prefer,
    objections: { base: base.objections, head: head.objections },
    reason: String(raw.reason ?? '').slice(0, 400),
  };
}

/** One job per sample; the head page alternates between A and B. */
export function planJobs(
  archetypes,
  samplesPerPersona = PAIR_POLICY.samplesPerPersona
) {
  return archetypes.flatMap(persona =>
    Array.from({ length: samplesPerPersona }, (_, i) => ({
      personaId: persona.id,
      control: Boolean(persona.control),
      brief: persona.brief,
      headIs: i % 2 === 0 ? 'B' : 'A',
      index: i,
    }))
  );
}

/** Blocker categories named by at least `votes` samples on one side. */
function blockersOn(samples, side, votes) {
  const counts = new Map();
  for (const sample of samples) {
    const seen = new Set(
      sample.objections[side]
        .filter(o => o.severity === 'blocker')
        .map(o => o.category)
    );
    for (const category of seen)
      counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, n]) => n >= votes)
    .map(([category]) => category)
    .sort();
}

export function summarizePersona(id, control, samples, policy = PAIR_POLICY) {
  const pBase = mean(samples.map(s => s.pBase));
  const pHead = mean(samples.map(s => s.pHead));
  const preferHead = samples.filter(s => s.prefer === 'head').length;
  const preferBase = samples.filter(s => s.prefer === 'base').length;
  const baseBlockers = blockersOn(samples, 'base', policy.blockerVotes);
  const headBlockers = blockersOn(samples, 'head', policy.blockerVotes);
  const delta = pHead - pBase;
  return {
    id,
    control,
    coherent: samples.length,
    pBase: round(pBase),
    pHead: round(pHead),
    delta: round(delta),
    preferHead,
    preferBase,
    leans:
      delta > 0 && preferHead > preferBase
        ? 'head'
        : delta < 0 && preferBase > preferHead
          ? 'base'
          : 'none',
    newBlockers: headBlockers.filter(c => !baseBlockers.includes(c)),
    clearedBlockers: baseBlockers.filter(c => !headBlockers.includes(c)),
  };
}

/**
 * The promotion rule. promote = the challenger is better, reject = worse,
 * hold = cannot tell (noise, too few samples, an undiscriminating judge).
 */
export function decidePair(personas, policy = PAIR_POLICY) {
  const reasons = [];
  const icp = personas.filter(p => !p.control);
  const control = personas.filter(p => p.control);
  const thin = personas.filter(p => p.coherent < policy.minCoherentPerPersona);
  if (!icp.length)
    return {
      verdict: 'hold',
      reasons: ['no ICP personas scored'],
      meanDelta: 0,
    };
  if (thin.length) {
    reasons.push(
      `too few coherent samples for ${thin.map(p => p.id).join(', ')}`
    );
    return {
      verdict: 'hold',
      reasons,
      meanDelta: round(mean(icp.map(p => p.delta))),
    };
  }
  const meanDelta = round(mean(icp.map(p => p.delta)));
  const toHead = icp.filter(p => p.leans === 'head').length;
  const toBase = icp.filter(p => p.leans === 'base').length;
  const blocked = personas.filter(p => p.newBlockers.length);
  if (blocked.length) {
    reasons.push(
      `new blocker on the challenger: ${blocked.map(p => `${p.id} (${p.newBlockers.join(', ')})`).join('; ')}`
    );
    return { verdict: 'reject', reasons, meanDelta, toHead, toBase };
  }
  const eager = control.filter(p => p.pHead > policy.controlMaxP);
  if (eager.length) {
    reasons.push(
      `control persona ${eager.map(p => p.id).join(', ')} would start too (p ${eager.map(p => p.pHead).join(', ')}); the judge is not discriminating`
    );
    return { verdict: 'hold', reasons, meanDelta, toHead, toBase };
  }
  if (meanDelta >= policy.minDelta && toHead >= policy.minPersonasAgreeing) {
    reasons.push(
      `challenger up ${meanDelta} with ${toHead} of ${icp.length} buyers leaning to it`
    );
    return { verdict: 'promote', reasons, meanDelta, toHead, toBase };
  }
  if (meanDelta <= -policy.minDelta && toBase >= policy.minPersonasAgreeing) {
    reasons.push(
      `challenger down ${-meanDelta} with ${toBase} of ${icp.length} buyers leaning to the champion`
    );
    return { verdict: 'reject', reasons, meanDelta, toHead, toBase };
  }
  reasons.push(
    `shift ${meanDelta} is inside the noise floor (${policy.minDelta}) or buyers split (${toHead} to ${toBase})`
  );
  return { verdict: 'hold', reasons, meanDelta, toHead, toBase };
}
