import { describe, expect, it } from 'vitest';
import { buildAgentDemandReceipt } from './agent-demand';
import { buildDemandMap } from './demand-map';

const base = {
  surface: 'mcp',
  tool: 'release.schedule',
  args: {},
  startedAt: Date.parse('2026-11-30T00:00:00Z'),
  supported: false,
  answer: 'none',
  result: 'unsupported-tool',
  secret: 'test-only-key',
} as const;

function headers(ip: string, extra?: Record<string, string>) {
  return new Headers({ 'x-vercel-forwarded-for': ip, ...extra });
}

describe('agent demand receipts', () => {
  it('clusters equivalent tool names and preserves raw receipts without counting retries as independent demand', () => {
    const first = buildAgentDemandReceipt({
      ...base,
      headers: headers('192.0.2.1'),
    });
    const retry = buildAgentDemandReceipt({
      ...base,
      tool: 'Release_schedule',
      headers: headers('192.0.2.1', { 'mcp-session-id': 'new-session' }),
    });
    const independent = buildAgentDemandReceipt({
      ...base,
      headers: headers('192.0.2.2'),
    });
    const synthetic = buildAgentDemandReceipt({
      ...base,
      headers: headers('192.0.2.3', { 'x-synthetic-monitoring': '1' }),
    });
    const receipts = [first, retry, independent, synthetic];
    expect(new Set(receipts.map(row => row.receiptId)).size).toBe(4);
    expect(retry.signal.rawRequest).toBe('Release_schedule');
    expect(buildDemandMap(receipts.map(row => row.signal))).toMatchObject([
      { supported: false, independentSources: 2, syntheticSources: 1 },
    ]);
  });

  it('keeps only public structured artist identities and ignores caller-controlled identity headers', () => {
    const receipt = buildAgentDemandReceipt({
      ...base,
      tool: 'artist.search_or_import',
      args: {
        input:
          'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb?secret=private-query',
        draft_token: 'private-capability',
      },
      headers: new Headers({
        'x-forwarded-for': '192.0.2.1',
        'mcp-session-id': 'private-session',
        'user-agent': 'jovie-cli/1.0',
      }),
    });
    expect(receipt.signal.surface).toBe('cli');
    expect(receipt.signal.entity?.kind).toBe('artist');
    expect(receipt.signal.provenance.kind).toBe('unknown');
    expect(JSON.stringify(receipt)).not.toMatch(/private-|192\.0\.2\.1/);
  });
});
