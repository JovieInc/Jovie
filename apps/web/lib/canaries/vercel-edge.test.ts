import { describe, expect, it } from 'vitest';
import {
  formatM2RevenuePathSummary,
  runM2RevenuePathCanary,
} from './m2-revenue-path';
import {
  classifyVercelEdgeResponse,
  VERCEL_PLATFORM_RUNBOOK,
} from './vercel-edge';

/**
 * Shape of the real response jov.ie returned to a cloud runner on
 * 2026-12-13 22:39Z, after bot_protection moved to challenge on Dec 11.
 * Token and request id removed; the page is cut to its <title>.
 */
const CHECKPOINT_HEADERS = {
  'cache-control': 'private, no-store, max-age=0',
  'content-type': 'text/html; charset=utf-8',
  server: 'Vercel',
  'x-vercel-challenge-token': '<redacted>',
  'x-vercel-mitigated': 'challenge',
} as const;
const CHECKPOINT_BODY =
  '<!DOCTYPE html><html><head><title>Vercel Security Checkpoint</title></head><body></body></html>';

describe('classifyVercelEdgeResponse', () => {
  it('names the Security Checkpoint from the Dec 13 capture', () => {
    const block = classifyVercelEdgeResponse({
      status: 429,
      headers: new Headers(CHECKPOINT_HEADERS),
      body: CHECKPOINT_BODY,
    });
    expect(block?.kind).toBe('vercel-security-checkpoint');
    expect(block?.statusCode).toBe(429);
    expect(block?.evidence).toEqual([
      'x-vercel-mitigated: challenge',
      'x-vercel-challenge-token',
      'body: Vercel Security Checkpoint',
    ]);
    expect(block?.detail).toContain('not an app outage');
    expect(block?.detail).toContain(VERCEL_PLATFORM_RUNBOOK);
  });

  it('catches the checkpoint from headers alone (HEAD or unread body)', () => {
    const block = classifyVercelEdgeResponse({
      status: 429,
      headers: { 'X-Vercel-Mitigated': 'challenge' },
    });
    expect(block?.kind).toBe('vercel-security-checkpoint');
  });

  it('catches the checkpoint page even when a proxy drops the headers', () => {
    const block = classifyVercelEdgeResponse({
      status: 403,
      headers: {},
      body: '<p>Failed to verify your browser</p> Code 21',
    });
    expect(block?.kind).toBe('vercel-security-checkpoint');
  });

  it('names a firewall deny rule', () => {
    const block = classifyVercelEdgeResponse({
      status: 403,
      headers: { 'x-vercel-mitigated': 'deny' },
    });
    expect(block?.kind).toBe('vercel-firewall-deny');
  });

  it('names Deployment Protection on a 401 SSO wall', () => {
    const block = classifyVercelEdgeResponse({
      status: 401,
      headers: {},
      body: '<title>Authentication Required</title>',
    });
    expect(block?.kind).toBe('vercel-deployment-protection');
  });

  it('leaves app-made 429s and 401s alone', () => {
    expect(
      classifyVercelEdgeResponse({
        status: 429,
        headers: { 'retry-after': '10' },
        body: '{"error":"rate limited"}',
      })
    ).toBeNull();
    expect(
      classifyVercelEdgeResponse({
        status: 401,
        headers: {},
        body: '{"error":"Unauthorized"}',
      })
    ).toBeNull();
    expect(
      classifyVercelEdgeResponse({ status: 200, headers: {}, body: '<html>' })
    ).toBeNull();
  });
});

describe('M2 revenue canary behind the Security Checkpoint', () => {
  it('names the checkpoint instead of a bare HTTP 429', async () => {
    const receipt = await runM2RevenuePathCanary({
      baseUrl: 'https://jov.ie',
      fetchImpl: async () =>
        new Response(CHECKPOINT_BODY, {
          status: 429,
          headers: CHECKPOINT_HEADERS,
        }),
    });

    expect(receipt.pass).toBe(false);
    expect(receipt.edgeBlock).toBe('vercel-security-checkpoint');
    for (const step of receipt.steps) {
      expect(step.ok).toBe(false);
      expect(step.edgeBlock).toBe('vercel-security-checkpoint');
      expect(step.detail).toContain('Vercel Security Checkpoint');
      expect(step.evidence).toContain('x-vercel-mitigated: challenge');
    }
    expect(formatM2RevenuePathSummary(receipt)).toContain(
      'edge: vercel-security-checkpoint'
    );
  });

  it('leaves app failures as they were', async () => {
    const receipt = await runM2RevenuePathCanary({
      baseUrl: 'https://jov.ie',
      fetchImpl: async () => new Response('down', { status: 503 }),
    });
    expect(receipt.pass).toBe(false);
    expect(receipt.edgeBlock).toBeUndefined();
    expect(receipt.steps[0]?.detail).toMatch(/503/);
  });
});
