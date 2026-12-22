import { describe, expect, it } from 'vitest';
import { parseLinearAsk } from './linear-ask';
import {
  linearUploadProxyPath,
  prepareOperatorInboxBody,
} from './linear-inbox-body';
import {
  LINEAR_REAL_UPLOAD_PATH,
  PEN_DRAFT_JOV16823_BODY,
  PEN_DRAFT_REAL_UPLOAD_BODY,
} from './linear-inbox-body.fixtures';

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

  it('keeps a real signed Linear upload as an inline image', () => {
    const proxied = `/api/admin/hud/linear-upload/${LINEAR_REAL_UPLOAD_PATH}`;
    expect(prepareOperatorInboxBody(PEN_DRAFT_REAL_UPLOAD_BODY)).toContain(
      `![homepage](${proxied})`
    );
    expect(
      prepareOperatorInboxBody(
        `<linear-image quality="preview">{"type":"image","attrs":{"src":"https://uploads.linear.app/${LINEAR_REAL_UPLOAD_PATH}?signature=x","alt":"homepage"}}</linear-image>`
      )
    ).toBe(`![homepage](${proxied})`);
    expect(
      linearUploadProxyPath(
        `https://uploads.linear.app/${LINEAR_REAL_UPLOAD_PATH}/../secret`
      )
    ).toBeNull();
    expect(
      linearUploadProxyPath('https://uploads.linear.app/not-a-workspace/x')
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
