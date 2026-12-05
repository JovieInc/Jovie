import { describe, expect, it } from 'vitest';
import { aiPlatformEgress, MUSIC_MCP_AI_EGRESS_CONFIG } from './ai-egress';

describe('aiPlatformEgress', () => {
  it.each([
    ['160.79.104.0', 'anthropic'],
    ['160.79.111.255', 'anthropic'],
    ['153.61.208.1', 'anthropic'],
    ['153.61.223.254', 'anthropic'],
    ['::ffff:160.79.105.7', 'anthropic'],
  ])('maps %s to %s', (ip, platform) => {
    expect(aiPlatformEgress(ip)).toBe(platform);
  });

  it.each([
    '160.79.103.255',
    '160.79.112.0',
    '153.61.224.0',
    '192.0.2.1',
    '2607:6bc0::1',
    'unknown',
    '160.79.104',
    '160.79.104.256',
  ])('leaves %s on the per-IP budget', ip => {
    expect(aiPlatformEgress(ip)).toBeNull();
  });

  it('keeps a fixed, Redis-backed ceiling for the shared platform budget', () => {
    expect(MUSIC_MCP_AI_EGRESS_CONFIG).toMatchObject({
      limit: 600,
      window: '1 m',
      algorithm: 'fixed-window',
      requireRedis: true,
    });
  });
});
