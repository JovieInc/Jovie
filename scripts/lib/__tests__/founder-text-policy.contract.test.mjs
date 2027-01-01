import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FOUNDER_TEXT_SMS_SPEND_PERCENTS,
  founderTextForSpend,
} from '../spend-guard.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

const FOUNDER_TEXT_SMS_TOPICS = [
  'prod-down',
  'security',
  'spend',
  'morning-brief',
  'metric-drop',
];
const FOUNDER_TEXT_DASHBOARD_ONLY_ALERT_KINDS = ['signup', 'stuck', 'test'];

function read(path) {
  return readFileSync(join(root, path), 'utf8');
}

test('Jovie SMS policy and spend-guard share Tim’s allowlist', () => {
  const smsPolicy = read('apps/web/lib/founder-alerts/sms-policy.ts');
  for (const topic of FOUNDER_TEXT_SMS_TOPICS) {
    assert.match(smsPolicy, new RegExp(`'${topic}'`));
  }
  assert.match(smsPolicy, /FOUNDER_SMS_SPEND_PERCENTS = \[75, 100\]/);
  for (const kind of FOUNDER_TEXT_DASHBOARD_ONLY_ALERT_KINDS) {
    assert.match(smsPolicy, new RegExp(`${kind}: 'push-email-only'`));
  }
  assert.match(smsPolicy, /return urgent \? 'sms' : 'ovie-dashboard'/);
  assert.deepEqual([...FOUNDER_TEXT_SMS_SPEND_PERCENTS], [75, 100]);
  assert.equal(founderTextForSpend([50]), 'ovie-dashboard');
  assert.equal(founderTextForSpend([50, 75]), 'sms');
  assert.equal(founderTextForSpend([50, 75, 90, 100]), 'sms');
  assert.equal(founderTextForSpend([], { nearPause: true }), 'sms');
});

test('delivery skips SMS instead of treating a policy refusal as a backup', () => {
  const server = read('apps/web/lib/founder-alerts/server.ts');
  assert.match(server, /founderAlertMayText/);
  assert.match(server, /let backup = texts >= 2 \|\| !mayText/);
  const delivery = read('apps/web/lib/founder-alerts/delivery.ts');
  assert.match(delivery, /founderAlertMayText/);
  assert.match(delivery, /why: 'text: sms class'/);
});

test('customer voice sends founderText and accepts dashboard delivery', () => {
  const capture = read('apps/web/lib/customer-voice/capture.server.ts');
  assert.match(capture, /founderText: customerVoiceFounderText/);
  assert.match(capture, /'dashboard'/);
  assert.match(capture, /'ovie-dashboard'/);
  const docs = read('docs/operations/founder-text-policy.md');
  assert.match(docs, /Non-urgent customer messages/);
  assert.match(docs, /Vercel \*\*75%\*\* and \*\*100%\*\*/);
});

test('overnight grouping still texts when a member is a payment', () => {
  const server = read('apps/web/lib/founder-alerts/server.ts');
  assert.match(server, /overnightMemberKinds/);
  const policy = read('apps/web/lib/founder-alerts/sms-policy.ts');
  assert.match(policy, /overnightMemberKinds/);
});
