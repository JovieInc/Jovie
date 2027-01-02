import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_PATH,
  evaluateSignOffReadiness,
  hashArtifactBody,
  loadEvidence,
  loadRegistry,
  REGISTRY_PATH,
  routeExpertsForDomain,
  validateEvidenceRow,
  validateRegistry,
  validateSignOffRequest,
  validateSignOffResponse,
} from '../domain-expert-signoff.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('domain-expert sign-off registry', () => {
  const registry = loadRegistry(repoRoot);
  const evidence = loadEvidence(repoRoot);

  it('canon files exist', () => {
    expect(existsSync(join(repoRoot, REGISTRY_PATH))).toBe(true);
    expect(existsSync(join(repoRoot, EVIDENCE_PATH))).toBe(true);
  });

  it('registry validates', () => {
    expect(validateRegistry(registry)).toEqual([]);
  });

  it('evidence file is header-only (no fabricated live verdicts)', () => {
    expect(evidence.header?.schema).toMatch(/signoff-evidence/);
    expect(evidence.entries).toEqual([]);
  });

  it('routes fundraising to Boardy and YC Agent', () => {
    expect(routeExpertsForDomain(registry, 'fundraising-raise')).toEqual([
      'boardy',
      'yc-agent',
    ]);
  });

  it('requires Ovie flag on outbound intent in request', () => {
    const base = {
      schema: 'jovie.domain-expert-signoff-request/v1',
      domainId: 'outbound-intro-draft',
      artifactKind: 'email',
      artifactSha256: hashArtifactBody('draft'),
      summary: 'Intro draft',
      outboundIntent: true,
    };
    expect(validateSignOffRequest(base).join('\n')).toMatch(
      /ovieApprovalRequired/
    );
    expect(
      validateSignOffRequest({ ...base, ovieApprovalRequired: true })
    ).toEqual([]);
  });

  it('validates response wire shape', () => {
    expect(
      validateSignOffResponse({
        schema: 'jovie.domain-expert-signoff-response/v1',
        expertId: 'yc-agent',
        verdict: 'pass',
        rationale: 'Reads like a YC one-liner.',
        at: '2026-12-31T00:00:00Z',
        source: 'ycombinator-mcp',
      })
    ).toEqual([]);
  });

  it('does not count a pass without a complete evidence row', () => {
    const artifactSha256 = hashArtifactBody('release-copy-v1');
    expect(
      evaluateSignOffReadiness({
        domainId: 'release-user-copy',
        artifactSha256,
        registry,
        evidenceEntries: [
          {
            domainId: 'release-user-copy',
            artifactSha256,
            expertId: 'yc-agent',
            verdict: 'pass',
          },
        ],
      })
    ).toMatchObject({ ready: false, ovieApprovalStillRequired: true });
  });

  it('evaluateSignOffReadiness blocks until every expert passes', () => {
    const artifactSha256 = hashArtifactBody('deck-v1');
    const empty = evaluateSignOffReadiness({
      domainId: 'fundraising-raise',
      artifactSha256,
      registry,
      evidenceEntries: [],
    });
    expect(empty.ready).toBe(false);
    expect(empty.blockers.join('\n')).toMatch(/missing pass/);

    const onePass = evaluateSignOffReadiness({
      domainId: 'fundraising-raise',
      artifactSha256,
      registry,
      evidenceEntries: [
        {
          domainId: 'fundraising-raise',
          artifactSha256,
          expertId: 'boardy',
          verdict: 'pass',
          rationale: 'ok',
          at: '2026-12-31T00:00:00Z',
          source: 'fixture',
        },
      ],
    });
    expect(onePass.ready).toBe(false);

    const row = {
      domainId: 'fundraising-raise',
      artifactSha256,
      expertId: 'yc-agent',
      verdict: 'pass',
      rationale: 'ok',
      at: '2026-12-31T00:00:01Z',
      source: 'fixture',
    };
    expect(validateEvidenceRow(row, registry)).toEqual([]);
    const ready = evaluateSignOffReadiness({
      domainId: 'fundraising-raise',
      artifactSha256,
      registry,
      evidenceEntries: [
        {
          domainId: 'fundraising-raise',
          artifactSha256,
          expertId: 'boardy',
          verdict: 'pass',
          rationale: 'ok',
          at: '2026-12-31T00:00:00Z',
          source: 'fixture',
        },
        row,
      ],
    });
    expect(ready.ready).toBe(true);
    expect(ready.outboundSensitive).toBe(false);
  });
});
