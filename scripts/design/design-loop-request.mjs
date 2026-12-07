#!/usr/bin/env node
/**
 * Design loop stage 2b: redesign requests as files (docs/design-system/DESIGN_LOOP.md).
 *
 * The cloud never drives Pen. It writes a request folder per surface that
 * needs a new frame; the Pen driver on Tim's Mac takes a request under its own
 * writer lease, draws candidates and writes them back into the same folder.
 * `collect` turns those candidates into stage 2a (critique) input. Files are
 * the only coordination surface: one writer per canvas.
 *
 *   node scripts/design/design-loop-request.mjs write --queue <queue.json> \
 *     [--dir <loop dir>] [--renders <triptych dir>] [--top 1] \
 *     [--surface <name> --why taste|conversion]
 *   node scripts/design/design-loop-request.mjs collect [--dir <loop dir>] [--out <json>]
 *   node scripts/design/design-loop-request.mjs publish [--dir <loop dir>]
 *   node scripts/design/design-loop-request.mjs sync [--dir <loop dir>]
 *
 * publish sends each candidate whose critique.json says pass to Ovie
 * (POST /api/ovie/design-candidates) and sync writes Tim's answer back as
 * decision.json. Both need JOVIE_OVIE_TOKEN (an Ovie OAuth bearer);
 * JOVIE_ORIGIN defaults to https://jov.ie.
 *
 * Layout under the loop dir (default DESIGN_LOOP_DIR, else ~/Documents/Jovie/Design Loop):
 *   requests/<id>/request.json                 cloud writes once, never edits
 *   requests/<id>/render-*.png                 current production render
 *   requests/<id>/lease.json                   driver writes when it takes the request
 *   requests/<id>/candidates/<n>/candidate.json + frame.png   driver writes
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readJsonOrNull } from './design-loop-rank.mjs';

export const DESIGN_LOOP_REQUEST_SCHEMA = 'jovie.design-loop-request/v1';
export const DESIGN_LOOP_CANDIDATE_SCHEMA = 'jovie.design-loop-candidate/v1';
export const DESIGN_LOOP_SUBMISSION_SCHEMA =
  'jovie.design-loop-candidate-submission/v1';
export const DESIGN_LOOP_CRITIQUE_SCHEMA = 'jovie.design-loop-critique/v1';
export const DESIGN_LOOP_CRITIQUE_INPUT_SCHEMA =
  'jovie.design-loop-critique-input/v1';
export const DEFAULT_DESIGN_LOOP_DIR = '~/Documents/Jovie/Design Loop';
export const REDESIGN_REASONS = Object.freeze([
  'no-locked-frame',
  'taste',
  'conversion',
]);

/** The rules every candidate is critiqued against (repo paths). */
export const TASTE_RULES = Object.freeze([
  'docs/design-system/TASTE_LIBRARY.md',
  'docs/design-system/anti-slop-rules.json',
  'DESIGN.md',
]);

/** Resolve the loop folder: explicit, then DESIGN_LOOP_DIR, then the default. */
export function resolveLoopDir(dir, env = process.env) {
  const raw = dir || env.DESIGN_LOOP_DIR || DEFAULT_DESIGN_LOOP_DIR;
  return raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw;
}

/**
 * Which lane a ranked queue item belongs to. A drifting surface whose frames
 * all have a locked Pen node is code drift: the Pen match loop fixes code
 * (build lane). A drifting surface with a frame that has no locked node has
 * nothing to match, so the frame itself must be drawn (redesign lane).
 */
export function laneOf(item) {
  if (item?.state !== 'drifting') return null;
  const frames = item.frames ?? [];
  return frames.some(f => f.verdict === 'fail' && !f.penNodeId)
    ? 'redesign'
    : 'build';
}

const shortSha = sha => (typeof sha === 'string' ? sha.slice(0, 8) : 'nosha');

/**
 * Build redesign requests from a ranked queue (jovie.design-loop-queue/v1).
 * Takes the top `top` redesign-lane surfaces, plus any surface named in
 * `surfaces` (a taste or conversion call), worst first.
 * @param {any} queue
 * @param {{ top?: number, surfaces?: string[], why?: string, at?: string, priorVerdicts?: Record<string, any[]> }} [options]
 */
export function buildRedesignRequests(queue, options = {}) {
  const top = Number.isInteger(options.top) ? options.top : 1;
  const named = new Set(options.surfaces ?? []);
  const why = REDESIGN_REASONS.includes(options.why) ? options.why : 'taste';
  const at = options.at ?? new Date().toISOString();
  const items = queue?.items ?? [];
  const auto = items.filter(i => laneOf(i) === 'redesign').slice(0, top);
  const picked = [
    ...auto.map(item => ({ item, why: 'no-locked-frame' })),
    ...items
      .filter(i => named.has(i.surface) && !auto.includes(i))
      .map(item => ({ item, why })),
  ];
  return picked.map(({ item, why: reason }) => {
    const failing = (item.frames ?? []).filter(f => f.verdict === 'fail');
    return {
      schema: DESIGN_LOOP_REQUEST_SCHEMA,
      id: `${item.surface}-${shortSha(queue.sha)}`,
      surface: item.surface,
      why: reason,
      score: item.score,
      severity: item.severity,
      penNodeIds: failing.map(f => f.penNodeId).filter(Boolean),
      sections: failing.map(f => ({
        sectionId: f.sectionId,
        route: f.route,
        viewport: f.viewport,
        penNodeId: f.penNodeId ?? null,
        ssim: f.ssim,
        render: f.triptych ? `render-${basename(f.triptych)}` : null,
      })),
      rules: [...TASTE_RULES],
      priorVerdicts: options.priorVerdicts?.[item.surface] ?? [],
      refs: item.refs,
      sha: queue.sha ?? null,
      runUrl: queue.runUrl ?? null,
      createdAt: at,
      driver: {
        lease: 'pen-writer-lease/v1 (scripts/design-write-swarm/contract.mjs)',
        writeBack:
          'candidates/<n>/candidate.json (jovie.design-loop-candidate/v1) + frame.png',
      },
    };
  });
}

/**
 * Write each request into its own folder. A folder that already holds a
 * request.json is left alone: the driver may hold a lease on it.
 * @param {string} dir
 * @param {any[]} requests
 * @param {{ renders?: string }} [options]
 * @returns {{ written: string[], skipped: string[] }}
 */
export function writeRequests(dir, requests, options = {}) {
  const { renders } = options;
  const written = [];
  const skipped = [];
  for (const request of requests) {
    const folder = join(dir, 'requests', request.id);
    const file = join(folder, 'request.json');
    if (existsSync(file)) {
      skipped.push(request.id);
      continue;
    }
    mkdirSync(folder, { recursive: true });
    for (const section of request.sections) {
      if (!section.render || !renders) continue;
      const source = join(renders, section.render.replace(/^render-/, ''));
      if (existsSync(source))
        copyFileSync(source, join(folder, section.render));
      else section.render = null;
    }
    writeFileSync(file, `${JSON.stringify(request, null, 2)}\n`);
    written.push(request.id);
  }
  return { written, skipped };
}

/** Problems with a driver-written candidate; empty means usable. */
export function validateCandidate(doc) {
  const problems = [];
  if (!doc || typeof doc !== 'object') return ['candidate.json is not JSON'];
  if (doc.schema !== DESIGN_LOOP_CANDIDATE_SCHEMA)
    problems.push(`schema must be ${DESIGN_LOOP_CANDIDATE_SCHEMA}`);
  if (typeof doc.requestId !== 'string' || !doc.requestId)
    problems.push('requestId is required');
  if (!Array.isArray(doc.penNodeIds) || doc.penNodeIds.length === 0)
    problems.push('penNodeIds must list the drawn frames');
  if (typeof doc.image !== 'string' || !doc.image.endsWith('.png'))
    problems.push('image must name the PNG in this folder');
  return problems;
}

const dirs = path => {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name)
      .sort();
  } catch {
    return [];
  }
};

/**
 * Stage 2a input: every driver candidate under the loop dir, with its request.
 * A candidate that is malformed or missing its PNG is reported, never dropped.
 */
export function collectCandidates(dir) {
  const ready = [];
  const rejected = [];
  for (const id of dirs(join(dir, 'requests'))) {
    const folder = join(dir, 'requests', id);
    const request = readJsonOrNull(join(folder, 'request.json'));
    for (const n of dirs(join(folder, 'candidates'))) {
      const base = join(folder, 'candidates', n);
      const doc = readJsonOrNull(join(base, 'candidate.json'));
      const problems = validateCandidate(doc);
      if (doc && doc.requestId !== id)
        problems.push(`requestId ${doc.requestId} does not match folder ${id}`);
      if (!request) problems.push('request.json is missing');
      if (doc?.image && !existsSync(join(base, doc.image)))
        problems.push(`${doc.image} is missing`);
      const ref = { requestId: id, candidate: n, path: base };
      if (problems.length) rejected.push({ ...ref, problems });
      else
        ready.push({
          ...ref,
          surface: request.surface,
          why: request.why,
          image: join(base, doc.image),
          penNodeIds: doc.penNodeIds,
          rules: request.rules,
          priorVerdicts: request.priorVerdicts,
        });
    }
  }
  return { schema: DESIGN_LOOP_CRITIQUE_INPUT_SCHEMA, ready, rejected };
}

/** The first section render the request carries, if its file exists. */
function renderOf(requestFolder) {
  const request = readJsonOrNull(join(requestFolder, 'request.json'));
  for (const section of request?.sections ?? []) {
    const file = section.render && join(requestFolder, section.render);
    if (file && existsSync(file)) return file;
  }
  return null;
}

function apiOf(options) {
  const origin = options.origin ?? 'https://jov.ie';
  return {
    url: `${origin}/api/ovie/design-candidates`,
    headers: {
      authorization: `Bearer ${options.token}`,
      'content-type': 'application/json',
    },
    fetch: options.fetch ?? globalThis.fetch,
  };
}

/**
 * Stage 3: every ready candidate whose critique passed becomes an Ovie card.
 * Tim only sees candidates that passed, so one with no passing critique.json
 * is skipped, never sent. Sending the same candidate again replays.
 * @param {string} dir
 * @param {{ token: string, origin?: string, fetch?: typeof fetch }} options
 */
export async function publishCandidates(dir, options) {
  const api = apiOf(options);
  const result = { published: [], skipped: [], failed: [] };
  for (const c of collectCandidates(dir).ready) {
    const ref = `${c.requestId}/${c.candidate}`;
    const critique = readJsonOrNull(join(c.path, 'critique.json'));
    if (critique?.verdict !== 'pass') {
      result.skipped.push(ref);
      continue;
    }
    const render = renderOf(join(dir, 'requests', c.requestId));
    const response = await api.fetch(api.url, {
      method: 'POST',
      headers: api.headers,
      body: JSON.stringify({
        schema: DESIGN_LOOP_SUBMISSION_SCHEMA,
        requestId: c.requestId,
        candidate: c.candidate,
        surface: c.surface,
        why: c.why,
        penNodeIds: c.penNodeIds,
        frame: readFileSync(c.image).toString('base64'),
        render: render ? readFileSync(render).toString('base64') : null,
      }),
    });
    if (response.ok) result.published.push(ref);
    else result.failed.push(`${ref}: HTTP ${response.status}`);
  }
  return result;
}

/**
 * Write Tim's answer beside each published candidate as decision.json; the
 * driver treats `locked: true` as the locked frame. Pending ones stay
 * unwritten.
 * @param {string} dir
 * @param {{ token: string, origin?: string, fetch?: typeof fetch }} options
 */
export async function syncDecisions(dir, options) {
  const api = apiOf(options);
  const decided = [];
  for (const c of collectCandidates(dir).ready) {
    if (existsSync(join(c.path, 'decision.json'))) continue;
    const query = new URLSearchParams({
      requestId: c.requestId,
      candidate: c.candidate,
    });
    const response = await api.fetch(`${api.url}?${query}`, {
      headers: api.headers,
    });
    if (!response.ok) continue;
    const status = await response.json();
    if (status.status === 'pending') continue;
    writeFileSync(
      join(c.path, 'decision.json'),
      `${JSON.stringify(status, null, 2)}\n`
    );
    decided.push(`${c.requestId}/${c.candidate}`);
  }
  return decided;
}

async function sendToOvie(command, dir) {
  const token = process.env.JOVIE_OVIE_TOKEN;
  if (!token) {
    console.error('design-loop-request: JOVIE_OVIE_TOKEN is required');
    process.exit(2);
  }
  const options = { token, origin: process.env.JOVIE_ORIGIN };
  if (command === 'sync') {
    const decided = await syncDecisions(dir, options);
    console.log(`design-loop-request: ${decided.length} decided`);
    for (const ref of decided) console.log(`  = ${ref}`);
    return;
  }
  const result = await publishCandidates(dir, options);
  console.log(
    `design-loop-request: ${result.published.length} sent to Ovie, ` +
      `${result.skipped.length} without a passing critique`
  );
  for (const line of result.failed) console.log(`  ! ${line}`);
  if (result.failed.length) process.exit(1);
}

function main() {
  const [command] = process.argv.slice(2);
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      queue: { type: 'string' },
      dir: { type: 'string' },
      renders: { type: 'string' },
      top: { type: 'string' },
      surface: { type: 'string', multiple: true },
      why: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const dir = resolveLoopDir(values.dir);
  if (command === 'write') {
    const queue = readJsonOrNull(values.queue);
    if (!queue) {
      console.error(
        'design-loop-request: --queue <design-loop-queue.json> is required'
      );
      process.exit(2);
    }
    const requests = buildRedesignRequests(queue, {
      top: values.top ? Number(values.top) : 1,
      surfaces: values.surface ?? [],
      why: values.why,
    });
    const { written, skipped } = writeRequests(dir, requests, {
      renders: values.renders,
    });
    console.log(
      `design-loop-request: ${written.length} written, ` +
        `${skipped.length} already requested (${dir})`
    );
    for (const id of written) console.log(`  + ${id}`);
    return;
  }
  if (command === 'collect') {
    const result = collectCandidates(dir);
    if (values.out)
      writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
    console.log(
      `design-loop-request: ${result.ready.length} candidates ready, ` +
        `${result.rejected.length} rejected`
    );
    for (const r of result.rejected)
      console.log(
        `  ! ${r.requestId}/${r.candidate}: ${r.problems.join('; ')}`
      );
    return;
  }
  if (command === 'publish' || command === 'sync') {
    return sendToOvie(command, dir);
  }
  console.error(
    'usage: design-loop-request.mjs write|collect|publish|sync [options]'
  );
  process.exit(2);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
