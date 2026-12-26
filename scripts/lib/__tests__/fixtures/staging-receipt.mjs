import { spawnSync } from 'node:child_process';
import { expect } from 'vitest';

export function controllerAccepts(controller, receipt, sha, deploymentId) {
  const script = controller.jobs['authorize-production'].steps.find(
    step => step.id === 'authorize'
  ).run;
  const start = script.indexOf('jq -e --arg sha "$staging_receipt_sha"');
  const firstQuote = script.indexOf("'", start);
  const lastQuote = script.indexOf(
    '\' "$staging_receipt_dir/staging-deployment-receipt.json"',
    firstQuote
  );
  const query = script.slice(firstQuote + 1, lastQuote);
  expect(start).toBeGreaterThan(0);
  expect(lastQuote).toBeGreaterThan(firstQuote);
  const result = spawnSync(
    'jq',
    ['-e', '--arg', 'sha', sha, '--arg', 'deployment', deploymentId, query],
    { input: JSON.stringify(receipt), encoding: 'utf8' }
  );
  return result.status === 0;
}
