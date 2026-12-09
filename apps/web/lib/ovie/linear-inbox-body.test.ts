import { describe, expect, it } from 'vitest';
import { parseLinearAsk } from './linear-ask';
import {
  linearUploadProxyPath,
  prepareOperatorInboxBody,
} from './linear-inbox-body';
import { PEN_DRAFT_JOV16823_BODY } from './linear-inbox-body.fixtures';

describe('linear-inbox-body', () => {
  it('rewrites uploads.linear.app to the founder-scoped proxy', () => {
    expect(
      linearUploadProxyPath(
        'https://uploads.linear.app/asset/c4f0f8d0-pen-draft-chat-pitch-cards.png'
      )
    ).toBe(
      '/api/admin/hud/linear-upload/asset/c4f0f8d0-pen-draft-chat-pitch-cards.png'
    );
    expect(linearUploadProxyPath('https://evil.example/asset/x')).toBeNull();
    expect(
      linearUploadProxyPath('https://uploads.linear.app/../../../etc/passwd')
    ).toBeNull();
  });

  it('normalizes linear-image nodes and preserves pen-draft content when parsing asks', () => {
    const ask = parseLinearAsk(PEN_DRAFT_JOV16823_BODY);
    expect(ask.body).toContain('<linear-image>');
    expect(ask.body).toContain('uploads.linear.app');
    expect(ask.body.endsWith('…')).toBe(false);

    const prepared = prepareOperatorInboxBody(ask.body);
    expect(prepared).toContain('/api/admin/hud/linear-upload/asset/');
    expect(prepared).not.toContain('uploads.linear.app');
    expect(prepared).not.toContain('<linear-image>');
  });
});
