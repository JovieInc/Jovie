/**
 * Adapter that turns existing visual producer artifacts into the Muse listing
 * receipt schema `trust-surface-visual/v1` (JOV-9759 / MAR-9).
 *
 * Producers this adapts (it does not render or certify itself):
 * - `jovie-route-dom-certification/v1` route-DOM snapshots (PR Visual Review /
 *   screenshots.yml) — preferred; already keyed by route + viewport
 * - `jovie.marketing-critic-finding/v1` finding rows (optional overlay)
 * - screen-audit judge rows `{ principle, finding, evidence }` (optional; no
 *   width of their own — applied to every required width for that route)
 *
 * `footer-nav` is synthetic: findings are taken from the homepage (`/`) whose
 * elements mention site chrome (header / footer / nav / banner / contentinfo),
 * or from an explicit `footer-nav` keyed artifact when a producer emits one.
 *
 * Missing producer evidence for a required TRUST_ROUTES × TRUST_WIDTHS cell is
 * recorded as a severe finding so the gate stays fail-closed and informative.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  PLATFORMS,
  type Platform,
  TRUST_ROUTES,
  TRUST_WIDTHS,
} from './readiness';

export const TRUST_SURFACE_VISUAL_SCHEMA = 'trust-surface-visual/v1' as const;
export const FOOTER_NAV_ROUTE = 'footer-nav' as const;
export const ROUTE_DOM_CERTIFICATION_SCHEMA =
  'jovie-route-dom-certification/v1' as const;
export const MARKETING_CRITIC_FINDING_SCHEMA =
  'jovie.marketing-critic-finding/v1' as const;

/**
 * Taste / polish kinds that stay minor for the listing gate. Kinds also listed
 * in SEVERE_ROUTE_DOM_KINDS (blank-media, overlay-on-proof, clipped-heading)
 * stay severe — severityForRouteDomKind checks severe first.
 */
const MINOR_ROUTE_DOM_KINDS = new Set<string>([
  'nested-decorative-surface',
  'stranded-text',
  'heading-hierarchy-inversion',
  'misaligned-text-stack',
  'orphaned-line',
  'placeholder-copy',
  'axis-mixing',
  'semantic-duplicate',
  'text-dump-section',
]);

export type TrustSeverity = 'severe' | 'minor';

export interface TrustFinding {
  readonly severity: TrustSeverity;
  readonly finding: string;
}

export interface TrustSurfaceResult {
  readonly route: (typeof TRUST_ROUTES)[number];
  readonly width: (typeof TRUST_WIDTHS)[number];
  readonly findings: readonly TrustFinding[];
}

export interface TrustSurfaceVisualReceipt {
  readonly schema: typeof TRUST_SURFACE_VISUAL_SCHEMA;
  readonly id: string;
  readonly sourceGitSha: string | null;
  readonly results: readonly TrustSurfaceResult[];
}

export interface RouteDomCell {
  readonly route: string;
  readonly width: number;
  readonly findings: readonly TrustFinding[];
}

/** Blocking / trust-breaking route-DOM kinds. Everything else is minor. */
export const SEVERE_ROUTE_DOM_KINDS = new Set<string>([
  'unintended-overlap',
  'unreachable-content',
  'duplicate-hero',
  'container-width-sheet',
  'raw-control',
  'layout-shift',
  'overlay-on-proof',
  'blank-media',
  'clipped-heading',
]);

/** Site-chrome selectors used to project homepage findings onto `footer-nav`. */
const CHROME_ELEMENT =
  /\b(header|footer|nav|banner|contentinfo|site-header|site-footer|public-shell)\b/i;

const VIEWPORT_WIDTH: Record<string, number> = {
  mobile: 390,
  phone: 390,
  '390': 390,
  desktop: 1440,
  wide: 1440,
  '1440': 1440,
};

const rec = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export function resolveViewportWidth(
  viewport: string | number | null | undefined
): number | null {
  if (typeof viewport === 'number' && Number.isFinite(viewport))
    return Math.round(viewport);
  if (typeof viewport !== 'string' || !viewport.trim()) return null;
  const named = VIEWPORT_WIDTH[viewport.trim().toLowerCase()];
  if (named) return named;
  const match = /(\d{3,4})/.exec(viewport);
  return match ? Number(match[1]) : null;
}

export function severityForRouteDomKind(kind: string): TrustSeverity {
  if (SEVERE_ROUTE_DOM_KINDS.has(kind)) return 'severe';
  if (MINOR_ROUTE_DOM_KINDS.has(kind)) return 'minor';
  return 'severe';
}

export function findingFromRouteDom(raw: unknown): TrustFinding | null {
  const finding = rec(raw);
  if (!finding) return null;
  const kind = typeof finding.kind === 'string' ? finding.kind : 'unknown';
  const message =
    typeof finding.message === 'string' && finding.message.trim()
      ? finding.message.trim()
      : kind;
  const elements = Array.isArray(finding.elements)
    ? finding.elements.filter((e): e is string => typeof e === 'string')
    : [];
  const suffix = elements.length ? ` [${elements.join(', ')}]` : '';
  return {
    severity: severityForRouteDomKind(kind),
    finding: `${kind}: ${message}${suffix}`,
  };
}

export function isChromeFinding(finding: TrustFinding): boolean {
  return CHROME_ELEMENT.test(finding.finding);
}

async function walk(
  dir: string,
  name: string,
  found: string[] = []
): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, name, found);
    else if (entry.name === name) found.push(path);
  }
  return found;
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

/**
 * Load route-DOM certification snapshots from a downloaded artifacts tree
 * (any nesting). Mirrors `scripts/invariants/screen-audit.mjs#loadArtifacts`
 * but keeps only the trust widths and maps findings to severity.
 */
export async function loadRouteDomCells(artifactsRoot: string): Promise<{
  readonly headSha: string | null;
  readonly cells: readonly RouteDomCell[];
}> {
  const cells: RouteDomCell[] = [];
  let headSha: string | null = null;
  for (const receiptPath of await walk(artifactsRoot, 'receipt.json')) {
    const receipt = rec(await readJson(receiptPath));
    if (receipt?.schemaVersion !== ROUTE_DOM_CERTIFICATION_SCHEMA) continue;
    if (typeof receipt.sourceGitSha === 'string')
      headSha ??= receipt.sourceGitSha;
    for (const item of Array.isArray(receipt.receipts)
      ? receipt.receipts
      : []) {
      const entry = rec(item);
      if (!entry || typeof entry.route !== 'string') continue;
      const width = resolveViewportWidth(
        typeof entry.viewport === 'string' || typeof entry.viewport === 'number'
          ? entry.viewport
          : null
      );
      if (
        width === null ||
        !(TRUST_WIDTHS as readonly number[]).includes(width)
      )
        continue;
      const snapshotPath =
        typeof entry.snapshotPath === 'string' ? entry.snapshotPath : null;
      if (!snapshotPath) continue;
      const snapshot = rec(
        await readJson(join(dirname(receiptPath), snapshotPath))
      );
      const rawFindings = Array.isArray(snapshot?.findings)
        ? snapshot.findings
        : [];
      cells.push({
        route: entry.route,
        width,
        findings: rawFindings
          .map(findingFromRouteDom)
          .filter((f): f is TrustFinding => f !== null),
      });
    }
  }
  return { headSha, cells };
}

/** Optional marketing-critic finding rows (JSON array or JSONL). */
export function loadMarketingCriticFindings(raw: string): TrustFindingRow[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const rows: unknown[] = trimmed.startsWith('[')
    ? (JSON.parse(trimmed) as unknown[])
    : trimmed
        .split(/\r?\n/)
        .filter(Boolean)
        .map(line => JSON.parse(line));
  return rows.flatMap(row => {
    const record = rec(row);
    if (!record || record.kind !== 'finding') return [];
    if (
      record.schema &&
      record.schema !== MARKETING_CRITIC_FINDING_SCHEMA &&
      record.schemaVersion !== MARKETING_CRITIC_FINDING_SCHEMA
    )
      return [];
    if (typeof record.route !== 'string') return [];
    const width = resolveViewportWidth(
      typeof record.width === 'number' || typeof record.width === 'string'
        ? record.width
        : null
    );
    if (width === null || !(TRUST_WIDTHS as readonly number[]).includes(width))
      return [];
    const detector =
      typeof record.detector === 'string' ? record.detector : 'critic';
    const message =
      typeof record.message === 'string' && record.message.trim()
        ? record.message.trim()
        : detector;
    // Shadow-mode critic findings stay minor until a detector is promoted.
    const severity: TrustSeverity =
      record.mode === 'blocking' || record.severity === 'severe'
        ? 'severe'
        : 'minor';
    return [
      {
        route: record.route,
        width,
        finding: {
          severity,
          finding: `critic ${detector}: ${message}`,
        },
      },
    ];
  });
}

export interface TrustFindingRow {
  readonly route: string;
  readonly width: number;
  readonly finding: TrustFinding;
}

export interface JudgeFinding {
  readonly principle: string;
  readonly finding: string;
  readonly evidence: string;
}

/** Judge rows have no width; they apply to every required width for a route. */
export function expandJudgeFindings(
  byRoute: Record<string, readonly JudgeFinding[]>
): TrustFindingRow[] {
  const rows: TrustFindingRow[] = [];
  for (const [route, items] of Object.entries(byRoute)) {
    for (const item of items) {
      if (
        typeof item?.principle !== 'string' ||
        typeof item?.finding !== 'string' ||
        !item.finding.trim() ||
        typeof item?.evidence !== 'string' ||
        !item.evidence.trim()
      )
        continue;
      // Intent / seams / inevitability block trust; continuity / subtraction are polish.
      const severity: TrustSeverity = [
        'intent',
        'seams',
        'inevitability',
      ].includes(item.principle)
        ? 'severe'
        : 'minor';
      for (const width of TRUST_WIDTHS) {
        rows.push({
          route,
          width,
          finding: {
            severity,
            finding: `judge ${item.principle}: ${item.finding.trim()} (${item.evidence.trim()})`,
          },
        });
      }
    }
  }
  return rows;
}

function cellKey(route: string, width: number): string {
  return `${route}|${width}`;
}

function collectFor(
  route: string,
  width: number,
  cells: readonly RouteDomCell[],
  extras: readonly TrustFindingRow[]
): TrustFinding[] {
  const findings: TrustFinding[] = [];
  for (const cell of cells) {
    if (cell.route !== route || cell.width !== width) continue;
    findings.push(...cell.findings);
  }
  for (const row of extras) {
    if (row.route !== route || row.width !== width) continue;
    findings.push(row.finding);
  }
  return findings;
}

/**
 * Build a complete TRUST_ROUTES × TRUST_WIDTHS receipt. `footer-nav` reuses
 * homepage chrome findings (or an explicit footer-nav cell when present).
 */
export function buildTrustSurfaceVisualReceipt(input: {
  readonly id: string;
  readonly sourceGitSha?: string | null;
  readonly cells?: readonly RouteDomCell[];
  readonly extras?: readonly TrustFindingRow[];
}): TrustSurfaceVisualReceipt {
  const cells = input.cells ?? [];
  const extras = input.extras ?? [];
  const covered = new Set(
    cells
      .map(c => cellKey(c.route, c.width))
      .concat(extras.map(e => cellKey(e.route, e.width)))
  );
  const results: TrustSurfaceResult[] = [];
  for (const route of TRUST_ROUTES) {
    for (const width of TRUST_WIDTHS) {
      let findings: TrustFinding[];
      if (route === FOOTER_NAV_ROUTE) {
        const explicit = collectFor(FOOTER_NAV_ROUTE, width, cells, extras);
        const fromHome = collectFor('/', width, cells, extras).filter(
          isChromeFinding
        );
        findings = explicit.length ? explicit : fromHome;
        const homeCovered =
          covered.has(cellKey('/', width)) ||
          covered.has(cellKey(FOOTER_NAV_ROUTE, width));
        if (!homeCovered) {
          findings = [
            {
              severity: 'severe',
              finding: `missing producer evidence for ${FOOTER_NAV_ROUTE} at ${width} (needs homepage or footer-nav cell)`,
            },
          ];
        }
      } else {
        findings = collectFor(route, width, cells, extras);
        if (!covered.has(cellKey(route, width))) {
          findings = [
            {
              severity: 'severe',
              finding: `missing producer evidence for ${route} at ${width}`,
            },
          ];
        }
      }
      results.push({ route, width, findings });
    }
  }
  return {
    schema: TRUST_SURFACE_VISUAL_SCHEMA,
    id: input.id,
    sourceGitSha: input.sourceGitSha ?? null,
    results,
  };
}

export async function writeTrustSurfaceVisualReceipt(
  receipt: TrustSurfaceVisualReceipt,
  receiptsDir: string,
  platforms: readonly Platform[] = PLATFORMS
): Promise<readonly string[]> {
  const written: string[] = [];
  const body = `${JSON.stringify(receipt, null, 2)}\n`;
  for (const platform of platforms) {
    const path = join(receiptsDir, platform, 'trust-surface-visual.json');
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body, 'utf8');
    written.push(path);
  }
  return written;
}

/** Count severe findings — useful for CLI exit status without claiming ready. */
export function countSevereFindings(
  receipt: TrustSurfaceVisualReceipt
): number {
  let n = 0;
  for (const row of receipt.results)
    for (const finding of row.findings)
      if (finding.severity === 'severe') n += 1;
  return n;
}
