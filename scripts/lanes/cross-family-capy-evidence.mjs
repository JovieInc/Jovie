import { ATTESTATION_RE } from '../lib/cross-family-review.mjs';

const SHA = /^[0-9a-f]{40}$/;
const ADVISORY = /Advisory review by ([^,\r\n]+), a Capy agent/gi;
const SIGNATURE = /^Advisory review by ([^,\r\n]+), a Capy agent$/;
const IDENTITY = /^[ \t]*Reviewer-(model|provider|family):[ \t]*([^\r\n]*)$/gim;
const UNAVAILABLE = /\bmodel,[ \t]*exact[ \t]+ID[ \t]+unavailable\b/gi;
const RECEIPT = /<!--\s*skill-pack-agent-review\/v1\s+(\{[\s\S]*?\})\s*-->/gi;
const UNKNOWN = 'unverifiable-model';

function providerModel(provider, knownFamilies) {
  const word = String(provider ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  if (word === 'grok' || word === 'x.ai') return 'vercel-ai-gateway/xai';
  const family =
    word === 'z.ai' ? 'zai' : word === 'moonshot' ? 'moonshotai' : word;
  return knownFamilies.has(family) ? `vercel-ai-gateway/${family}` : UNKNOWN;
}

function readCapyModelDeclarations(text, knownFamilies) {
  const models = Array.from(
    text.matchAll(ADVISORY),
    ([, model]) => model.trim() || UNKNOWN
  );
  const prose = text.replace(IDENTITY, (_, field, value) => {
    const [suffix] = value.matchAll(UNAVAILABLE);
    models.push(
      suffix
        ? providerModel(value.slice(0, suffix.index), knownFamilies)
        : field.toLowerCase() === 'model'
          ? value.trim() || UNKNOWN
          : providerModel(value, knownFamilies)
    );
    return '';
  });
  for (const match of prose.matchAll(UNAVAILABLE)) {
    const provider = prose
      .slice(Math.max(0, match.index - 80), match.index)
      .split(/[\r\n"“(]/)
      .at(-1)
      ?.trim()
      .replace(
        /^(?:(?:reviewed|generated|run) (?:by|with|using)|the review for this head records) (?:an? )?/i,
        ''
      );
    models.push(providerModel(provider, knownFamilies));
  }
  for (const { pattern, field } of [
    { pattern: RECEIPT, field: 'reviewer' },
    { pattern: ATTESTATION_RE, field: 'reviewerModel' },
  ]) {
    for (const [, raw] of text.matchAll(pattern)) {
      try {
        const model = JSON.parse(raw)?.[field];
        if (typeof model === 'string' && model.trim())
          models.push(model.trim());
        else if (model != null) models.push(UNKNOWN);
      } catch {
        models.push(UNKNOWN);
      }
    }
  }
  return models;
}

function readSignedCapyComments(comments, head, isCapy) {
  const models = [];
  for (const comment of comments ?? []) {
    if (!isCapy(comment?.authorLogin ?? '')) continue;
    const body = String(comment.body ?? '')
      .replace(/\r\n/g, '\n')
      .trimEnd();
    const [header, blank, target, verdict, ...extra] = body.split('\n');
    const model = SIGNATURE.exec(header)?.[1]?.trim();
    if (
      model &&
      blank === '' &&
      target === `Head: ${head}` &&
      verdict === 'Verdict: approved' &&
      !extra.length
    ) {
      models.push(model);
    } else if (body.search(ADVISORY) !== -1) {
      const mentionedHeads = body.toLowerCase().match(/\b[0-9a-f]{40}\b/g);
      if (!mentionedHeads || mentionedHeads.includes(head))
        return { veto: true, models };
    }
  }
  return { veto: false, models };
}

/** @typedef {{ body?: string, user?: { login?: string }, original_commit_id?: string }} InlineComment */
/** @param {InlineComment[] | null | undefined} comments */
function exactHeadCapyInlineBodies(comments, head, isCapy) {
  if (!Array.isArray(comments)) return null;
  const bodies = [];
  for (const comment of comments) {
    const login = comment?.user?.login;
    if (typeof login !== 'string' || !login.trim()) return null;
    if (!isCapy(login)) continue;
    const original = String(comment.original_commit_id ?? '').toLowerCase();
    if (!SHA.test(original)) return null;
    if (original !== head) continue;
    if (typeof comment.body !== 'string') return null;
    bodies.push(comment.body);
  }
  return bodies;
}

async function readCapyInlineComments(pullPath, readJson) {
  for (let page = 1, rows = []; page <= 30; page += 1) {
    const batch = await readJson(
      `${pullPath}/comments?per_page=100&page=${page}`
    );
    if (!Array.isArray(batch) || batch.length > 100) return null;
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
  return null;
}

export function auditCapyApproval(input, policy) {
  const {
    head,
    body,
    family,
    needsSignature,
    isCapy,
    knownFamilies,
    modelAdmission,
  } = policy;
  const signed = readSignedCapyComments(input.comments, head, isCapy);
  if (signed.veto) return { hold: 'capy-signed-review-not-approved' };
  if (needsSignature && !signed.models.length)
    return { hold: 'capy-signed-approval-missing' };
  const inline = exactHeadCapyInlineBodies(input.inlineComments, head, isCapy);
  if (!inline) return { hold: 'capy-inline-evidence-unreadable' };
  const models = [
    ...signed.models,
    ...[body, ...inline].flatMap(text =>
      readCapyModelDeclarations(text, knownFamilies)
    ),
  ];
  for (const model of models) {
    const verdict = modelAdmission(model, family);
    if (!verdict.ok) return { hold: verdict.reason };
  }
  return { signedModel: needsSignature ? signed.models[0] : undefined };
}

export async function withCapyInlineEvidence(
  input,
  pullPath,
  readJson,
  evaluate
) {
  const provisional = evaluate({ ...input, inlineComments: [] });
  if (!provisional.allowed || provisional.reason === 'non-agent-pr')
    return provisional;
  try {
    const inlineComments = await readCapyInlineComments(pullPath, readJson);
    return evaluate({ ...input, inlineComments });
  } catch {
    return { allowed: false, reason: 'capy-inline-evidence-unreadable' };
  }
}
