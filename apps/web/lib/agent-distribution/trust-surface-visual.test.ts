import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkTrustSurfaceVisual,
  TRUST_ROUTES,
  TRUST_WIDTHS,
} from './readiness';
import {
  buildTrustSurfaceVisualReceipt,
  countSevereFindings,
  expandJudgeFindings,
  findingFromRouteDom,
  isChromeFinding,
  loadMarketingCriticFindings,
  loadRouteDomCells,
  type RouteDomCell,
  resolveViewportWidth,
  severityForRouteDomKind,
  TRUST_SURFACE_VISUAL_SCHEMA,
  writeTrustSurfaceVisualReceipt,
} from './trust-surface-visual';

describe('trust-surface-visual adapter', () => {
  it('maps viewport names and numeric widths to TRUST_WIDTHS', () => {
    expect(resolveViewportWidth('mobile')).toBe(390);
    expect(resolveViewportWidth('desktop')).toBe(1440);
    expect(resolveViewportWidth(390)).toBe(390);
    expect(resolveViewportWidth('phone-390')).toBe(390);
    expect(resolveViewportWidth('odd')).toBeNull();
  });

  it('classifies route-DOM kinds into severe vs minor', () => {
    expect(severityForRouteDomKind('unintended-overlap')).toBe('severe');
    expect(severityForRouteDomKind('blank-media')).toBe('severe');
    expect(severityForRouteDomKind('stranded-text')).toBe('minor');
    expect(severityForRouteDomKind('nested-decorative-surface')).toBe('minor');
    expect(severityForRouteDomKind('unknown-kind')).toBe('severe');
  });

  it('formats route-DOM findings with elements', () => {
    expect(
      findingFromRouteDom({
        kind: 'stranded-text',
        message: 'orphaned label',
        elements: ['footer a'],
      })
    ).toEqual({
      severity: 'minor',
      finding: 'stranded-text: orphaned label [footer a]',
    });
  });

  it('detects chrome findings for the footer-nav projection', () => {
    expect(
      isChromeFinding({
        severity: 'minor',
        finding: 'stranded-text: gap [footer nav]',
      })
    ).toBe(true);
    expect(
      isChromeFinding({
        severity: 'minor',
        finding: 'stranded-text: gap [main h1]',
      })
    ).toBe(false);
  });

  it('builds a complete TRUST_ROUTES × TRUST_WIDTHS receipt from route-DOM cells', () => {
    const cells: RouteDomCell[] = TRUST_ROUTES.filter(
      r => r !== 'footer-nav'
    ).flatMap(route =>
      TRUST_WIDTHS.map(width => ({
        route,
        width,
        findings:
          route === '/pricing' && width === 390
            ? [
                {
                  severity: 'severe' as const,
                  finding: 'unintended-overlap: cards collide',
                },
              ]
            : route === '/' && width === 1440
              ? [
                  {
                    severity: 'minor' as const,
                    finding: 'stranded-text: footer link [footer a]',
                  },
                ]
              : [],
      }))
    );
    const receipt = buildTrustSurfaceVisualReceipt({
      id: 'vis-test-1',
      sourceGitSha: 'abc123',
      cells,
    });
    expect(receipt.schema).toBe(TRUST_SURFACE_VISUAL_SCHEMA);
    expect(receipt.results).toHaveLength(
      TRUST_ROUTES.length * TRUST_WIDTHS.length
    );
    const pricing = receipt.results.find(
      r => r.route === '/pricing' && r.width === 390
    );
    expect(pricing?.findings[0]?.severity).toBe('severe');
    const footerWide = receipt.results.find(
      r => r.route === 'footer-nav' && r.width === 1440
    );
    expect(footerWide?.findings).toEqual([
      {
        severity: 'minor',
        finding: 'stranded-text: footer link [footer a]',
      },
    ]);
    const footerNarrow = receipt.results.find(
      r => r.route === 'footer-nav' && r.width === 390
    );
    // Homepage covered at 390 with no chrome findings → empty footer-nav row.
    expect(footerNarrow?.findings).toEqual([]);
    expect(checkTrustSurfaceVisual(receipt).status).toBe('fail');
    expect(checkTrustSurfaceVisual(receipt).reasons).toContain(
      '1 severe finding(s) for /pricing at 390'
    );
  });

  it('records missing producer evidence as severe so the gate stays fail-closed', () => {
    const receipt = buildTrustSurfaceVisualReceipt({ id: 'empty' });
    expect(countSevereFindings(receipt)).toBe(
      TRUST_ROUTES.length * TRUST_WIDTHS.length
    );
    const gate = checkTrustSurfaceVisual(receipt);
    expect(gate.status).toBe('fail');
    expect(gate.receiptId).toBe('empty');
    // Presence of the receipt (status fail, not missing) with severe rows.
    expect(gate.reasons).toContain('1 severe finding(s) for / at 390');
    expect(gate.reasons).not.toContain('no receipt');
  });

  it('loads route-DOM artifacts and marketing-critic / judge extras', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tsv-'));
    try {
      const marketing = join(root, 'marketing');
      await mkdir(marketing, { recursive: true });
      await writeFile(
        join(marketing, 'home-mobile.json'),
        JSON.stringify({
          findings: [
            {
              kind: 'unintended-overlap',
              message: 'overlap',
              elements: ['div.a', 'div.b'],
            },
          ],
        })
      );
      await writeFile(
        join(marketing, 'receipt.json'),
        JSON.stringify({
          schemaVersion: 'jovie-route-dom-certification/v1',
          sourceGitSha: 'deadbeef',
          receipts: [
            {
              route: '/',
              viewport: 'mobile',
              state: 'default',
              snapshotPath: 'home-mobile.json',
              findingCount: 1,
            },
          ],
        })
      );
      const { headSha, cells } = await loadRouteDomCells(root);
      expect(headSha).toBe('deadbeef');
      expect(cells).toHaveLength(1);
      expect(cells[0]?.width).toBe(390);
      expect(cells[0]?.findings[0]?.severity).toBe('severe');

      const critic = loadMarketingCriticFindings(
        JSON.stringify([
          {
            kind: 'finding',
            schema: 'jovie.marketing-critic-finding/v1',
            route: '/support',
            width: 1440,
            detector: 'cookie-overlap',
            message: 'banner covers CTA',
            mode: 'blocking',
          },
          {
            kind: 'route-run',
            route: '/support',
            width: 1440,
          },
        ])
      );
      expect(critic).toEqual([
        {
          route: '/support',
          width: 1440,
          finding: {
            severity: 'severe',
            finding: 'critic cookie-overlap: banner covers CTA',
          },
        },
      ]);

      const judged = expandJudgeFindings({
        '/legal/privacy': [
          {
            principle: 'intent',
            finding: 'privacy CTA unclear',
            evidence: 'hero',
          },
          {
            principle: 'continuity',
            finding: 'spacing drift',
            evidence: 'section-2',
          },
        ],
      });
      expect(judged.filter(j => j.finding.severity === 'severe')).toHaveLength(
        TRUST_WIDTHS.length
      );
      expect(judged.filter(j => j.finding.severity === 'minor')).toHaveLength(
        TRUST_WIDTHS.length
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('writes the receipt under receipts/<platform>/trust-surface-visual.json', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tsv-out-'));
    try {
      const receipt = buildTrustSurfaceVisualReceipt({
        id: 'write-1',
        cells: TRUST_ROUTES.flatMap(route =>
          TRUST_WIDTHS.map(width => ({ route, width, findings: [] }))
        ),
      });
      // Explicit empty cells for every route including footer-nav → gate passes.
      expect(checkTrustSurfaceVisual(receipt).status).toBe('pass');
      const written = await writeTrustSurfaceVisualReceipt(receipt, root, [
        'muse',
      ]);
      expect(written).toEqual([
        join(root, 'muse', 'trust-surface-visual.json'),
      ]);
      const disk = JSON.parse(
        await readFile(join(root, 'muse', 'trust-surface-visual.json'), 'utf8')
      );
      expect(disk.schema).toBe(TRUST_SURFACE_VISUAL_SCHEMA);
      expect(disk.id).toBe('write-1');
      expect(disk.results).toHaveLength(
        TRUST_ROUTES.length * TRUST_WIDTHS.length
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
