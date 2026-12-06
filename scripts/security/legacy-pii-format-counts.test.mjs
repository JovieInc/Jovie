// ci-lane: script-contract-node group=security-findings
import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';
import test from 'node:test';
import { countLegacyPiiFormats } from './legacy-pii-format-counts.mjs';

test('reconciles a mixed synthetic batch using only aggregate counts', () => {
  const iv = Buffer.alloc(16, 1);
  const cipher = createCipheriv('aes-256-gcm', Buffer.alloc(32, 2), iv);
  const ciphertext = Buffer.concat([
    cipher.update('synthetic'),
    cipher.final(),
  ]);
  const parts = [iv, cipher.getAuthTag(), ciphertext].map(part =>
    part.toString('base64')
  );
  const legacy = parts.join(':');
  const invalidTag = [
    parts[0],
    Buffer.alloc(15).toString('base64'),
    parts[2],
  ].join(':');
  const noncanonical = [parts[0], parts[1], parts[2] + '='].join(':');

  assert.deepEqual(
    countLegacyPiiFormats([
      null,
      '',
      legacy,
      'synthetic-plaintext',
      '2001:db8::1',
      invalidTag,
      noncanonical,
      'unknown:format:with:more-parts',
    ]),
    {
      total: 8,
      absent: 1,
      empty: 1,
      legacyCiphertextCandidate: 1,
      plaintextOrUnrecognized: 5,
    }
  );
});

test('a well-formed tag with no authentication proof is only a candidate', () => {
  const component = Buffer.alloc(16).toString('base64');
  assert.equal(
    countLegacyPiiFormats([`${component}:${component}:YQ==`])
      .legacyCiphertextCandidate,
    1
  );
});
