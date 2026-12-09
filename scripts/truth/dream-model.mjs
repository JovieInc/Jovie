// Model half of the dream pass: the prompt, the strict output schema, and
// calls on the sanctioned Workers AI relay (routing.json dev.evals,
// JOV-10091: never a subscription CLI).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  callRelay,
  RelayTruncationError,
} from '../output-quality/judge-core.mjs';

const PROMPT_MAX_CHARS = 240_000;
// GLM reasons before it answers and the reasoning counts against max_tokens.
// The dev.evals route model reasons at `max` by default and overran both the relay default (12k)
// and 32k on main (JOV-16729), so the dream asks for `high` and leaves headroom.
export const DREAM_MAX_TOKENS = 64_000;
export const DREAM_REASONING_EFFORT = 'high';
const MAX_FINDINGS = 10;
const KINDS = [
  'unshipped',
  'ignored-constraint',
  'contradiction',
  'missing-truth',
];

// --- model ----------------------------------------------------------------

export function buildPrompt(truth, corpus, repoMap = []) {
  const prompt = [
    "You are the dream pass for Jovie. Below is the company truth (canon/truth.jsonl), every dated quote of Tim's that the repo kept, and a map of the product's pages.",
    'Find, ranked by upside:',
    '1. unshipped: something Tim said he wanted that the product or repo does not do yet.',
    '2. ignored-constraint: a rule Tim stated that code, copy or design currently breaks.',
    '3. contradiction: two canon docs (or a doc and a truth line) that disagree; the newer founder words win.',
    '4. missing-truth: something Tim said that belongs in the truth file and is not there.',
    'Never propose softening, generalising or "standardising" a founder line. Fix weaknesses at the extremes only.',
    'Every finding must quote Tim exactly as he appears below.',
    `Return at most ${MAX_FINDINGS} findings. Keep every field to one short sentence; implies lists at most three items.`,
    'Filed issues are one shippable slice per route+section; cross-slice waits use Linear blockedBy, never prose sequencing.',
    '',
    '## Truth',
    ...truth.entries.map(e => `- [${e.section}] ${e.statement}`),
    '',
    "## Tim's words",
    ...corpus.map(c => `- "${c.text}" (${c.date ?? 'undated'}, ${c.where})`),
    '',
    '## Product pages',
    'A page marked "(redirect only)" or "(alias only)" renders nothing of its own: it sends visitors to another page, so it is not a second surface.',
    ...repoMap.map(p => `- ${p}`),
  ].join('\n');
  return prompt.slice(0, PROMPT_MAX_CHARS);
}

const FINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['findings'],
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'kind',
          'title',
          'quote',
          'change',
          'implies',
          'route',
          'upside',
          'confidence',
          'why',
        ],
        properties: {
          kind: { type: 'string', enum: KINDS },
          title: { type: 'string' },
          quote: { type: 'string' },
          change: { type: 'string' },
          implies: { type: 'array', items: { type: 'string' } },
          route: { type: 'string', enum: ['correctness', 'taste'] },
          upside: { type: 'integer' },
          confidence: { type: 'number' },
          why: { type: 'string' },
        },
      },
    },
  },
};

export function parseModelOutput(text) {
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.findings)) return parsed.findings;
  } catch {
    // fall through to the bracket scan for fenced or chatty output
  }
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end < start) return [];
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
}

/**
 * How a page renders: its own UI, or only a redirect or re-export to another
 * page. Aliases are not duplicate surfaces, so the model must see the difference.
 * @param {string} src
 */
export function pageKind(src) {
  if (/export\s*\{\s*default\s*\}\s*from/u.test(src)) return 'alias';
  if (/\bredirect\w*\(/u.test(src) && !/(?:return|=>)\s*\(?\s*</u.test(src))
    return 'redirect';
  return 'page';
}

/** Page routes the product ships, so the model can judge what exists. */
export function repoMap(read = p => readFileSync(p, 'utf8')) {
  try {
    return execFileSync('git', ['ls-files', 'apps/web/app/**/page.tsx'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
      .map(p => {
        const route =
          p.replace(/^apps\/web\/app/u, '').replace(/\/page\.tsx$/u, '') || '/';
        let kind = 'page';
        try {
          kind = pageKind(read(p));
        } catch {}
        return kind === 'page' ? route : `${route} (${kind} only)`;
      });
  } catch {
    return [];
  }
}

/**
 * @typedef {{ model: string, content: string, schema: object, schemaName?: string, timeoutMs?: number, maxTokens?: number, reasoningEffort?: string }} RelayArgs
 * @param {string} prompt
 * @param {{ model: string, call?: (args: RelayArgs) => Promise<{ text: string }> }} options
 * @returns {Promise<string>}
 */
export async function dream(prompt, { model, call = callRelay }) {
  const request = {
    model,
    content: prompt,
    schema: FINDING_SCHEMA,
    schemaName: 'dream_findings',
    timeoutMs: 600_000,
    maxTokens: DREAM_MAX_TOKENS,
    reasoningEffort: DREAM_REASONING_EFFORT,
  };
  try {
    const { text } = await call(request);
    return text;
  } catch (error) {
    if (!(error instanceof RelayTruncationError)) throw error;
    console.warn(
      'Dream answer truncated; retrying once at low reasoning effort'
    );
    const { text } = await call({ ...request, reasoningEffort: 'low' });
    return text;
  }
}
