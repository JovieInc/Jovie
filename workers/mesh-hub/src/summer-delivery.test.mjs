import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import { signedSummerDelivery } from './summer-delivery.ts';

test('signs Summer’s full delivery envelope and retains the migration header', async () => {
  const url = 'https://summer.example.test/summer/v1/mesh/hub';
  const secret = 'synthetic-contract-test-key';
  const now = Date.parse('2026-12-01T20:32:00.000Z');
  const body = 'A test message';
  const message = {
    id: 'mesh-id',
    from: 'jovie',
    to: 'summer',
    correlationId: 'test-correlation',
    sha256: createHash('sha256').update(body).digest('hex'),
    body,
    refs: ['test-reference'],
    acceptedAt: '2026-12-01T20:31:00.000Z',
  };
  const delivery = await signedSummerDelivery(url, secret, message, now);
  const timestamp = String(now / 1000);
  const expected = createHmac('sha256', secret)
    .update(
      JSON.stringify([
        'summer.mesh-hub-delivery/v1',
        'POST',
        '/summer/v1/mesh/hub',
        timestamp,
        message.id,
        message.from,
        message.to,
        message.correlationId,
        message.sha256,
        message.refs,
        message.acceptedAt,
      ])
    )
    .digest('hex');
  const legacy = createHmac('sha256', secret)
    .update(`${timestamp}|${message.id}|${message.sha256}`)
    .digest('hex');
  assert.equal(delivery.headers['X-Mesh-Envelope-Signature'], expected);
  assert.equal(delivery.headers['X-Mesh-Signature'], legacy);
  assert.deepEqual(JSON.parse(delivery.body), message);
});
