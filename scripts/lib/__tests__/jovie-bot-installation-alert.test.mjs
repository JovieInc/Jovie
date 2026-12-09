import assert from 'node:assert/strict';
import test from 'node:test';

import {
  emitJovieBotInstallationAlert,
  JOVIE_BOT_INSTALLATION_ALERT_PCT,
} from '../jovie-bot-installation-alert.mjs';

test('emits at configured threshold for github-app-core', () => {
  const lines = [];
  const fired = emitJovieBotInstallationAlert(
    {
      id: 'github-app-core',
      usedPct: 81,
      plannedPct: 70,
      remaining: 900,
      limit: 5000,
    },
    line => lines.push(line)
  );
  assert.equal(fired, true);
  assert.match(lines[0], /112037986/);
  assert.match(lines[0], /81%/);
});

test('ignores buckets below threshold', () => {
  assert.equal(
    emitJovieBotInstallationAlert(
      { id: 'github-app-core', usedPct: 10, plannedPct: 10 },
      () => {
        throw new Error('should not emit');
      }
    ),
    false
  );
  assert.equal(
    emitJovieBotInstallationAlert(
      { id: 'github-user-core', usedPct: 99 },
      () => {
        throw new Error('should not emit');
      }
    ),
    false
  );
  assert.equal(JOVIE_BOT_INSTALLATION_ALERT_PCT, 80);
});
