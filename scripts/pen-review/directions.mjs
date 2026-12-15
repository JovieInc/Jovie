import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { recordDirections } from '../design/pen-eval-ledger.mjs';
import { judgeReference } from '../design-ref-judge.mjs';
import { frameDigest, isProposalFrame } from './frame-identity.mjs';
import { panelScore, runPanel } from './judges.mjs';
import { exportFramesHeadless, runPen } from './pen-bridge.mjs';

function findNode(tree, id) {
  if (tree.reusable || tree.ref || tree.enabled === false) return;
  if (tree.id === id) return tree;
  for (const child of tree.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
}

export function generateDirections(tree, seeds, { alternatives, media }) {
  const seen = new Set([frameDigest(tree)]);
  return ['layout', 'copy', 'mediaSubject', 'mediaType'].map(axis => {
    const seed = seeds[axis];
    const { id, value } = alternatives[seed] ?? {};
    const candidate = structuredClone(tree);
    const node = id && findNode(candidate, id);
    if (!node || typeof value !== 'string' || !value.trim())
      throw new Error(`Missing ${axis} alternative in proposal`);
    if (
      axis === 'layout' &&
      node.type === 'frame' &&
      ['horizontal', 'vertical'].includes(value)
    ) {
      node.layout = value;
    } else if (
      axis === 'copy' &&
      node.type === 'text' &&
      typeof node.content === 'string' &&
      value.length < node.content.length
    ) {
      node.content = value;
    } else if (
      axis.startsWith('media') &&
      node.fill?.type === 'image' &&
      /^images\/[\w/-]+\.\w+$/.test(value)
    ) {
      const before = media?.[node.fill.url];
      const after = media?.[value];
      if (
        !before?.subject ||
        !before.medium ||
        !after?.subject ||
        !after.medium ||
        (before.subject !== after.subject) !== (axis === 'mediaSubject') ||
        (before.medium !== after.medium) !== (axis === 'mediaType')
      )
        throw new Error(`Expected only ${axis} to change`);
      node.fill = { ...node.fill, url: value };
    } else throw new Error(`Invalid ${axis} alternative`);
    const digest = frameDigest(candidate);
    if (seen.has(digest)) throw new Error(`Duplicate ${axis} direction`);
    seen.add(digest);
    const key = axis.startsWith('media')
      ? 'fill'
      : axis === 'copy'
        ? 'content'
        : 'layout';
    return {
      axis,
      seed,
      digest,
      tree: candidate,
      id,
      patch: { [key]: node[key] },
    };
  });
}

export function scorePreview({ png, facts, brief, experiment }) {
  const { pack, root } = experiment;
  const values = new Set();
  const owners = new Set();
  const sizes = { width: facts.w, height: facts.h };
  for (const n of facts.nodes) {
    for (const value of [n.r?.fill, n.r?.fontSize]) {
      if (typeof value === 'string' || typeof value === 'number')
        values.add(String(value));
    }
    if (n.refName) owners.add(n.refName);
    if (n.nm) {
      sizes[`${n.nm}.width`] = n.w;
      sizes[`${n.nm}.height`] = n.h;
    }
  }
  return judgeReference(
    { pack, surface: brief.surface },
    root,
    () => ({ values: [...values], componentOwners: [...owners], sizes }),
    () => png
  );
}

function preview(tree) {
  const dir = mkdtempSync(join(tmpdir(), 'pen-direction-'));
  try {
    const [{ buf, facts }] = exportFramesHeadless([tree.id], dir, {
      treesReader: () => [tree],
      withFacts: true,
    });
    if (!facts) throw new Error('Missing direction preview facts');
    return { png: buf, facts };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function applyDirection({ id, patch }) {
  runPen([`Update(${JSON.stringify(id)},${JSON.stringify(patch)})`]);
}

export async function selectDirection(
  tree,
  brief,
  experiment,
  { capture = preview, score = scorePreview, panel = runPanel } = {}
) {
  const candidates = generateDirections(tree, brief.directions, experiment);
  const rows = [];
  for (const candidate of candidates) {
    const input = { ...capture(candidate.tree), brief, experiment };
    const { score: reference } = await score(input);
    rows.push({ candidate, input, reference, panel: null });
  }
  const fallback = rows.some(row => row.reference === null);
  for (const row of rows) {
    if (
      !fallback &&
      !rows.some(other => other !== row && other.reference === row.reference)
    )
      continue;
    row.panel = panelScore(
      await panel({ ...row.input, personas: brief.personas })
    );
    if (row.panel === null) throw new Error('Incomplete direction panel');
  }
  rows.sort(
    (a, b) => (fallback ? 0 : b.reference - a.reference) || b.panel - a.panel
  );
  const ranks = rows.map(
    ({ candidate: { axis, seed, digest }, reference, panel }, i) => ({
      axis,
      seed,
      digest,
      reference,
      panel,
      rank: i + 1,
    })
  );
  return {
    winner: rows[0].candidate,
    summary: { winner: ranks[0].axis, fallback, ranks },
  };
}

export function readExperiment(argv, cmd, ids, arg) {
  if (argv.includes('--held-out')) {
    if (cmd !== 'review' || ids.length !== 1)
      throw new Error('Evaluate one proposal at a time');
    const file = resolve(arg(argv, 'held-out', null));
    return {
      ...JSON.parse(readFileSync(file, 'utf8')),
      root: dirname(file),
      arm: arg(argv, 'arm', null),
    };
  }
  return null;
}

export async function prepareDirections({
  tree,
  receipt,
  dir,
  experiment,
  maxRounds,
  fixer,
  stateDir,
  directionTools,
  record,
  assertLease,
  getTrees,
}) {
  const {
    frame: { id },
    brief,
  } = receipt;
  const now = () => new Date().toISOString();
  const sha = value => createHash('sha256').update(value).digest('hex');
  if (
    !isProposalFrame(tree) ||
    experiment.digest !== receipt.digestBefore ||
    !['single', 'four'].includes(experiment.arm)
  )
    throw new Error('Expected a matching held-out proposal and arm');
  const { arm, root, ...inputs } = experiment;
  receipt.eval = {
    arm,
    caseHash: sha(JSON.stringify({ inputs, brief, maxRounds, fixer })),
    score: null,
  };
  if (arm === 'four') {
    const {
      select = selectDirection,
      apply = applyDirection,
      logDirections = r =>
        recordDirections(join(stateDir, 'pen-eval.jsonl'), r),
    } = directionTools;
    const startedAt = now();
    const { winner, summary } = await select(tree, brief, experiment);
    receipt.directions = { ...summary, startedAt, finishedAt: now() };
    logDirections(receipt);
    writeFileSync(join(dir, 'receipt.json'), JSON.stringify(receipt, null, 2));
    record({
      stage: 'pen-review-directions',
      frame: id,
      startedAt,
      finishedAt: receipt.directions.finishedAt,
      action: 'pass',
    });
    assertLease();
    if (frameDigest(getTrees([id])[0]) !== receipt.digestBefore)
      throw new Error('Proposal changed during selection');
    apply(winner);
  }
}
