import { describe, expect, it } from 'vitest';
import { customerVoiceSignatureHeaders } from './signature';

describe('customer voice handoff signatures', () => {
  const body = '{"schema":"jovie.customer-voice/v1","text":"Hello"}';
  const fixtureKey = '*'.repeat(32);

  it('signs the exact serialized body with the shared protocol', () => {
    expect(customerVoiceSignatureHeaders(body, fixtureKey)).toEqual({
      'x-jovie-customer-voice-signature':
        'sha256=0aac31237a30c75efced5f7f31323d64b91556fdf64391ce86ede77c4d6a3792',
    });
    expect(customerVoiceSignatureHeaders(body + '\n', fixtureKey)).not.toEqual(
      customerVoiceSignatureHeaders(body, fixtureKey)
    );
  });

  it.each(['', 'fixture'])('supports rollout before a key is ready', key => {
    expect(customerVoiceSignatureHeaders(body, key)).toEqual({});
  });
});
