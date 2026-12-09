/**
 * Retrieval critic: Opus 5.5 judges an image the way Tim would. It reads the
 * art direction bible and the anti-slop rules, then (in retrieval mode) the
 * 6–12 nearest keeps, kills and fixes from Tim's verdict ledger, with his
 * exact words and their images, and returns keep, kill or fix plus the rule
 * or call it leaned on. It fails closed: an unparseable or unsupported answer
 * is never a keep.
 *
 * Runs on the subscription CLIs only (subscriptionVisionTransport): no
 * gateway, no raw API key. When the Claude CLI call fails (usage out, not
 * signed in), it retries once on the art evaluator's OpenAI route through
 * Codex and says so in `fallbackFrom`, so the critic keeps working when one
 * vendor's usage runs out.
 *
 * An agent that is itself a vision model (a Codex or Claude task with no
 * nested CLI) judges in two steps: `--print-prompt` prints the full request,
 * the agent looks at the listed images and writes its JSON answer to a file,
 * then `--answer <file>` checks it fail-closed against the same retrieval.
 *
 *   node scripts/vision/taste-critic.mjs review --image <file> --text "<surface and context>" \
 *     [--mode retrieval|rules] [--model <family/name>] [--dry-run | --print-prompt | --answer <file>]
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from '../invariants/art-direction/paths.mjs';
import {
  readAllTasteLabels,
  resolveImage,
} from '../invariants/art-direction/taste-labels.mjs';
import { subscriptionVisionTransport } from './art-evaluator.mjs';
import {
  imageVector,
  imageVectors,
  nearestCalls,
  timVerdict,
} from './taste-library.mjs';

/**
 * Same model and subscription lane as the art evaluator, resolved from the
 * repo model map (ops/models/task-registry.json), so model moves update both.
 */
const ART_EVALUATOR = JSON.parse(
  readFileSync(
    new URL('../../ops/models/task-registry.json', import.meta.url),
    'utf8'
  )
).tasks.find(t => t.id === 'art-evaluator');
export const CRITIC_MODEL = ART_EVALUATOR.currentModel;
/** Second route when the first fails: the registry's OpenAI route, on Codex. */
export const CRITIC_FALLBACK_MODEL =
  (ART_EVALUATOR.alsoRoutes ?? []).find(m => m.startsWith('openai/')) ?? null;
export const CRITIC_SCHEMA = 'jovie-taste-critic/v1';
export const CRITIC_VERDICTS = Object.freeze(['keep', 'kill', 'fix']);
const BIBLE = 'docs/marketing/ART_DIRECTION_BIBLE.md';
const REGISTRY = 'docs/design-system/anti-slop-rules.json';
const MAX_CALL_IMAGES = 6;
const BIBLE_REF = /^bible-\d+(?:\.\d+)?$/u;

/** Points at the full, private art direction bible, kept outside the repo. */
export const PRIVATE_BIBLE_ENV = 'JOVIE_ART_DIRECTION_BIBLE';

/**
 * The bible's rule text. The full bible is private: read it from
 * JOVIE_ART_DIRECTION_BIBLE when set (rule sections 1–9, without the golden
 * example and open conflicts). Otherwise use the public file's rules, which
 * keep only what touches the product and the page.
 */
export function bibleRules(root = REPO_ROOT, env = process.env) {
  const privatePath = env[PRIVATE_BIBLE_ENV];
  if (privatePath) {
    const text = readFileSync(privatePath, 'utf8');
    const start = text.indexOf('## 1.');
    const end = text.indexOf('## 10.');
    return text
      .slice(start === -1 ? 0 : start, end === -1 ? undefined : end)
      .trim();
  }
  const text = readFileSync(join(root, BIBLE), 'utf8');
  const start = text.indexOf('## Public rules');
  if (start === -1)
    throw new Error(`${BIBLE} has no "## Public rules" section`);
  const next = text.indexOf('\n## ', start + 1);
  return text.slice(start, next === -1 ? undefined : next).trim();
}

export function asrRules(root = REPO_ROOT) {
  const { rules } = JSON.parse(readFileSync(join(root, REGISTRY), 'utf8'));
  return rules
    .filter(r =>
      (r.scope ?? []).some(s => ['marketing', 'artifact'].includes(s))
    )
    .map(r => ({ id: r.id, title: r.title, statement: r.statement }));
}

const abs = (root, path) => (isAbsolute(path) ? path : join(root, path));

/** System text, prompt and image list for one review. Pure, so it can be tested and dry-run. */
export function buildCriticPrompt({
  root = REPO_ROOT,
  subject,
  calls = [],
  bible = bibleRules(root),
  asr = asrRules(root),
}) {
  const images = [];
  const callLines = calls.map(({ row }) => {
    let pic = 'no image on file';
    if (row.image && images.length < MAX_CALL_IMAGES) {
      images.push(resolveImage(row, root));
      pic = `image file ${images.length}`;
    }
    const notes = [row.verdictNote, row.wordsNote].filter(Boolean).join(' ');
    return [
      `- [${row.id}] Tim: ${timVerdict(row.verdict).toUpperCase()} (${pic})`,
      `  Surface: ${row.surface}${row.frame ? `; frame: ${row.frame}` : ''}`,
      `  His words: "${row.words}"${notes ? `\n  Note: ${notes}` : ''}`,
      row.rules?.length ? `  Rules: ${row.rules.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  });
  images.push(abs(root, subject.image));
  const system = [
    "You are the design critic for Jovie's founder, Tim. Judge the image under review the way he would.",
    "Tim's own calls are ground truth. Where his nearest calls and the written rules disagree for this kind of frame, follow his calls.",
    'keep = ship it as is. kill = drop this direction. fix = the direction is right but it needs a named change.',
    'Answer with one JSON object and nothing else.',
  ].join(' ');
  const prompt = [
    '## Rules: the art direction bible (cite as bible-<section>.<rule>, e.g. bible-1.6)',
    bible,
    '## Anti-slop rules (cite by id)',
    asr.map(r => `- ${r.id} ${r.title}: ${r.statement}`).join('\n'),
    calls.length
      ? `## Tim's nearest calls (cite by [id])\n${callLines.join('\n')}`
      : null,
    '## Image under review',
    `${subject.text || 'No context given.'} It is the last image file (file ${images.length}).`,
    '## Answer',
    `{"schema":"${CRITIC_SCHEMA}","verdict":"keep|kill|fix","leanedOn":["ASR-0xx","bible-1.6","<call id>"],"reason":"one sentence","fix":"the change to make, when the verdict is fix"}`,
    'leanedOn must name at least one rule or call that decided the verdict.',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { system, prompt, images };
}

/**
 * Parse the critic's answer. Anything unparseable or unsupported fails closed.
 *
 * @param {string} text
 * @param {{ callIds?: string[], asrIds?: string[] }} [options]
 * @returns {Record<string, any>}
 */
export function parseCritic(text, { callIds = [], asrIds = [] } = {}) {
  const match = String(text ?? '').match(/\{[\s\S]*\}/u);
  if (!match) return { ok: false, error: 'no JSON in critic answer' };
  let out;
  try {
    out = JSON.parse(match[0]);
  } catch {
    return { ok: false, error: 'critic answer is not valid JSON' };
  }
  if (!CRITIC_VERDICTS.includes(out.verdict))
    return { ok: false, error: `bad verdict ${JSON.stringify(out.verdict)}` };
  const known = new Set([...callIds, ...asrIds]);
  const leanedOn = (Array.isArray(out.leanedOn) ? out.leanedOn : [])
    .map(String)
    .map(ref => ref.replace(/^\[|\]$/gu, ''))
    .filter(ref => known.has(ref) || BIBLE_REF.test(ref));
  if (!leanedOn.length)
    return { ok: false, error: 'critic named no known rule or call' };
  if (out.verdict === 'fix' && !out.fix)
    return { ok: false, error: 'fix verdict without the change to make' };
  return {
    ok: true,
    verdict: out.verdict,
    leanedOn,
    reason: String(out.reason ?? ''),
    ...(out.fix ? { fix: String(out.fix) } : {}),
  };
}

/**
 * Review one image. mode "retrieval" adds Tim's nearest calls; mode "rules"
 * is the rules-only baseline for the agreement test.
 *
 * @param {{ root?: string, image: string, text?: string, id?: string, mode?: string, k?: number, rows?: Array<Record<string, any>>, vectors?: Record<string, any>, transport?: (request: Record<string, any>) => Promise<string>, model?: string, fallbackModel?: string | null, dryRun?: boolean }} options
 * @returns {Promise<Record<string, any>>}
 */
export async function reviewImage({
  root = REPO_ROOT,
  image,
  text = '',
  id,
  mode = 'retrieval',
  k = 8,
  rows = readAllTasteLabels(root),
  vectors,
  transport = subscriptionVisionTransport(),
  model: requestedModel,
  fallbackModel = requestedModel === undefined ? CRITIC_FALLBACK_MODEL : null,
  dryRun = false,
}) {
  const model = requestedModel ?? CRITIC_MODEL;
  const imagePath = abs(root, image);
  if (!existsSync(imagePath))
    return { ok: false, mode, error: `image missing ${image}` };
  let calls = [];
  if (mode === 'retrieval') {
    calls = nearestCalls({
      rows,
      vectors: vectors ?? (await imageVectors(root, rows)),
      query: { id, text, vector: await imageVector(imagePath) },
      k,
    });
  }
  const request = buildCriticPrompt({
    root,
    subject: { image: imagePath, text },
    calls,
  });
  const neighbors = calls.map(c => c.row.id);
  if (dryRun) return { ok: true, mode, dryRun: true, neighbors, request };
  let answer;
  let used = model;
  let fallbackFrom;
  try {
    answer = await transport({ model, ...request });
  } catch (error) {
    if (!fallbackModel || fallbackModel === model)
      return { ok: false, mode, neighbors, error: error.message };
    fallbackFrom = { model, error: error.message };
    used = fallbackModel;
    try {
      answer = await transport({ model: fallbackModel, ...request });
    } catch (second) {
      return {
        ok: false,
        mode,
        neighbors,
        fallbackFrom,
        error: second.message,
      };
    }
  }
  const parsed = parseCritic(answer, {
    callIds: neighbors,
    asrIds: asrRules(root).map(r => r.id),
  });
  return {
    ...parsed,
    mode,
    model: used,
    neighbors,
    ...(fallbackFrom ? { fallbackFrom } : {}),
  };
}

/** Full request as plain text, for an agent that judges the images itself. */
export function printablePrompt({ system, prompt, images }) {
  return [
    system,
    prompt,
    '## Image files (open each one; numbered as above)',
    images.map((path, i) => `${i + 1}. ${path}`).join('\n'),
  ].join('\n\n');
}

async function cli(argv) {
  const [cmd, ...rest] = argv;
  const flag = name => {
    const i = rest.indexOf(`--${name}`);
    return i === -1 ? undefined : rest[i + 1];
  };
  const dryRun = rest.includes('--dry-run');
  const printPrompt = rest.includes('--print-prompt');
  const hasAnswer = rest.includes('--answer');
  const answerFile = flag('answer');
  const hasModel = rest.includes('--model');
  const model = flag('model');
  if (
    cmd !== 'review' ||
    !flag('image') ||
    [dryRun, printPrompt, hasAnswer].filter(Boolean).length > 1 ||
    (hasAnswer && (!answerFile || answerFile.startsWith('--') || hasModel)) ||
    (hasModel && (!model || model.startsWith('--')))
  ) {
    process.stderr.write(
      'usage: review --image <file> --text "<context>" [--mode retrieval|rules] [--dry-run | --print-prompt | --answer <file>]\n'
    );
    return 2;
  }
  const result = await reviewImage({
    image: resolve(flag('image')),
    text: flag('text') ?? '',
    mode: flag('mode') ?? 'retrieval',
    model: answerFile ? 'self/agent' : model,
    ...(answerFile
      ? {
          transport: async () =>
            readFileSync(answerFile === '-' ? 0 : answerFile, 'utf8'),
        }
      : {}),
    dryRun: dryRun || printPrompt,
  });
  if (printPrompt && result.request) {
    process.stdout.write(`${printablePrompt(result.request)}\n`);
    return 0;
  }
  const shown = result.dryRun
    ? {
        ...result,
        request: {
          ...result.request,
          prompt: `${result.request.prompt.length} chars`,
        },
      }
    : result;
  process.stdout.write(`${JSON.stringify(shown, null, 2)}\n`);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = await cli(process.argv.slice(2));
