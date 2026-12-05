/**
 * Taste library: embeddings and nearest-neighbour lookup over Tim's verdict
 * ledger (docs/design-system/taste-labels/labels.jsonl). The retrieval critic
 * (taste-critic.mjs) uses `nearestCalls` to show Opus the keeps, kills and
 * fixes that look most like the image under review.
 *
 * Embeddings are local and keyless: the `local-features-v1` backend reads the
 * pixels with sharp (a layout thumbnail plus a hue/saturation/value
 * histogram) and hashes the words around each call (surface, frame, Tim's
 * words). No provider account, no API key, no network. A learned backend
 * (CLIP or a hosted embedding model) can replace `imageVector` later, once the
 * library passes ~200 labels (design/research/taste-model.md).
 *
 * Index files: the public one covers the public seed rows; Tim's private
 * ledger keeps its own embeddings.json beside it, outside the repo.
 *
 *   node scripts/vision/taste-library.mjs embed            # refresh the image indexes
 *   node scripts/vision/taste-library.mjs nearest --image <file> [--text "<surface>"] [--k 8]
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from '../invariants/art-direction/paths.mjs';
import {
  privateLedger,
  readAllTasteLabels,
  readPrivateLabels,
  readTasteLabels,
  resolveImage,
  TASTE_DIR,
} from '../invariants/art-direction/taste-labels.mjs';

// sharp lives in the web app's dependencies, as for the art-direction images check.
const requireFromWeb = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);

/** Rename on any change to the features, so cached index vectors are rebuilt. */
export const EMBED_BACKEND = 'local-features-v1';
export const EMBED_INDEX = `${TASTE_DIR}/embeddings.json`;
export const TEXT_DIMS = 256;
export const K_MIN = 6;
export const K_MAX = 12;
const IMAGE_WEIGHT = 0.6;

const round = n => Math.round(n * 1e4) / 1e4;

function normalize(vector) {
  const norm = Math.hypot(...vector);
  return norm === 0 ? vector.map(() => 0) : vector.map(v => v / norm);
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

const tokens = text =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9.:/ ]+/gu, ' ')
    .split(/\s+/u)
    .filter(t => t.length > 1);

/** Signed feature hashing over words and word pairs. Deterministic, keyless. */
export function textVector(text, dims = TEXT_DIMS) {
  const vector = new Array(dims).fill(0);
  const words = tokens(text);
  const grams = [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
  for (const gram of grams) {
    const h = createHash('sha256').update(gram).digest();
    const slot = h.readUInt32BE(0) % dims;
    vector[slot] += h[4] & 1 ? 1 : -1;
  }
  return normalize(vector).map(round);
}

export const rowText = row =>
  [row.surface, row.frame, row.asset, row.words].filter(Boolean).join(' ');

function hsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h / 6, max === 0 ? 0 : d / max, max];
}

/**
 * Image features: an 8x8 greyscale layout thumbnail (mean-centred), and a
 * palette histogram: 12 hues x 2 saturations x 3 values for colored pixels,
 * plus 4 value bins for near-grey or near-black pixels (whose hue is noise).
 * Both blocks are unit length, so layout and palette weigh the same.
 */
export async function imageVector(file) {
  const sharp = requireFromWeb('sharp');
  const thumb = await sharp(file)
    .removeAlpha()
    .greyscale()
    .resize(8, 8, { fit: 'fill' })
    .raw()
    .toBuffer();
  const mean = thumb.reduce((s, v) => s + v, 0) / thumb.length;
  const layout = normalize([...thumb].map(v => v - mean));
  const { data, info } = await sharp(file)
    .removeAlpha()
    .resize(64, 64, { fit: 'inside' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const CHROMA = 12 * 2 * 3;
  const hist = new Array(CHROMA + 4).fill(0);
  for (let i = 0; i < data.length; i += info.channels) {
    const [h, s, v] = hsv(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255);
    if (s < 0.15 || v < 0.12) {
      hist[CHROMA + Math.min(3, Math.floor(v * 4))] += 1;
      continue;
    }
    const hb = Math.min(11, Math.floor(h * 12));
    const sb = s < 0.55 ? 0 : 1;
    const vb = Math.min(2, Math.floor(v * 3));
    hist[(hb * 2 + sb) * 3 + vb] += 1;
  }
  const palette = normalize(hist.map(Math.sqrt));
  return normalize([...layout, ...palette]).map(round);
}

const fileHash = file =>
  createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);

const privateIndex = ledger =>
  ledger ? join(dirname(ledger), 'embeddings.json') : null;

export function readEmbedIndex(
  root = REPO_ROOT,
  file = join(root, EMBED_INDEX)
) {
  if (!file || !existsSync(file))
    return { backend: EMBED_BACKEND, vectors: {} };
  return JSON.parse(readFileSync(file, 'utf8'));
}

// Index vectors are stored as space-separated strings, so the file stays
// one line per image and the formatter leaves it alone.
const encode = v => v.join(' ');
const decode = text => String(text).split(' ').map(Number);

/** Vectors for every labelled image, reusing index entries whose image is unchanged. */
export async function imageVectors(
  root = REPO_ROOT,
  rows = readAllTasteLabels(root),
  ledger = privateLedger()
) {
  const cached = {};
  for (const file of [join(root, EMBED_INDEX), privateIndex(ledger)]) {
    const index = readEmbedIndex(root, file);
    if (index.backend === EMBED_BACKEND) Object.assign(cached, index.vectors);
  }
  const vectors = {};
  for (const row of rows) {
    const path = resolveImage(row, root);
    if (!path || !existsSync(path)) continue;
    const sha = fileHash(path);
    vectors[row.id] =
      cached[row.id]?.sha === sha
        ? { sha, v: decode(cached[row.id].v) }
        : { sha, v: await imageVector(path) };
  }
  return vectors;
}

async function writeIndex(root, rows, file, ledger) {
  const vectors = await imageVectors(root, rows, ledger);
  const stored = Object.fromEntries(
    Object.entries(vectors).map(([id, { sha, v }]) => [
      id,
      { sha, v: encode(v) },
    ])
  );
  writeFileSync(
    file,
    `${JSON.stringify({ backend: EMBED_BACKEND, vectors: stored }, null, 2)}\n`
  );
  return Object.keys(stored).length;
}

/** Refresh the public index and, when configured, the private one beside Tim's ledger. */
export async function writeEmbedIndex(
  root = REPO_ROOT,
  ledger = privateLedger()
) {
  const counts = {
    public: await writeIndex(
      root,
      readTasteLabels(root),
      join(root, EMBED_INDEX),
      ledger
    ),
  };
  if (ledger)
    counts.private = await writeIndex(
      root,
      readPrivateLabels(ledger),
      privateIndex(ledger),
      ledger
    );
  return counts;
}

export const timVerdict = verdict =>
  ({ approve: 'keep', reject: 'kill', fix: 'fix' })[verdict] ?? null;

/**
 * The library rows nearest to a query, for few-shot critique. Held-out rows
 * and agent opinions are never returned. Within k, at least two keeps and two
 * kills or fixes are kept when the library has them, so the critic always
 * sees both sides of Tim's line.
 *
 * @param {{ rows: Array<Record<string, any>>, vectors?: Record<string, any>, query: { id?: string, text?: string, vector?: number[] }, k?: number }} options
 * @returns {Array<Record<string, any>>}
 */
export function nearestCalls({ rows, vectors = {}, query, k = 8 }) {
  const size = Math.max(K_MIN, Math.min(K_MAX, k));
  const qText = textVector(query.text ?? '');
  const pool = rows.filter(
    r => r.split !== 'heldout' && (r.by ?? 'tim') === 'tim' && r.id !== query.id
  );
  const scored = pool
    .map(row => {
      const text = cosine(qText, textVector(rowText(row)));
      const img =
        query.vector && vectors[row.id]
          ? cosine(query.vector, vectors[row.id].v)
          : null;
      const score =
        img === null ? text : IMAGE_WEIGHT * img + (1 - IMAGE_WEIGHT) * text;
      return { row, score: round(score), image: img !== null };
    })
    .sort((a, b) => b.score - a.score || a.row.id.localeCompare(b.row.id));
  const keeps = scored.filter(s => s.row.verdict === 'approve');
  const others = scored.filter(s => s.row.verdict !== 'approve');
  const picked = new Set([...keeps.slice(0, 2), ...others.slice(0, 2)]);
  for (const s of scored) {
    if (picked.size >= size) break;
    picked.add(s);
  }
  return [...picked]
    .sort((a, b) => b.score - a.score || a.row.id.localeCompare(b.row.id))
    .slice(0, size);
}

async function cli(argv) {
  const [cmd, ...rest] = argv;
  const flag = name => {
    const i = rest.indexOf(`--${name}`);
    return i === -1 ? undefined : rest[i + 1];
  };
  if (cmd === 'embed') {
    const counts = await writeEmbedIndex();
    process.stdout.write(
      `images embedded (${EMBED_BACKEND}): ${JSON.stringify(counts)}\n`
    );
    return 0;
  }
  if (cmd === 'nearest') {
    const image = flag('image');
    const rows = readAllTasteLabels();
    const hits = nearestCalls({
      rows,
      vectors: await imageVectors(REPO_ROOT, rows),
      query: {
        text: flag('text') ?? '',
        vector: image ? await imageVector(image) : undefined,
      },
      k: Number(flag('k') ?? 8),
    });
    for (const h of hits)
      process.stdout.write(
        `${h.score.toFixed(3)} ${timVerdict(h.row.verdict).padEnd(4)} ${h.row.id}  ${h.row.words.slice(0, 60)}\n`
      );
    return 0;
  }
  process.stderr.write(
    'usage: embed | nearest --image <file> [--text <t>] [--k n]\n'
  );
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = await cli(process.argv.slice(2));
