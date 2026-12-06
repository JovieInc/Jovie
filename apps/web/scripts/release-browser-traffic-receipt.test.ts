import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createReleaseBrowserTrafficReceipt } from './release-browser-traffic-receipt';

it('appends redacted counters for each invocation, host and metered path', () => {
  const directory = mkdtempSync(join(tmpdir(), 'release-browser-traffic-'));
  try {
    const outputPath = join(directory, 'receipt.ndjson');
    const metadata = {
      sha: 'abc123',
      targetHost: 'jov.ie',
      routeIds: ['public-profile-listen'],
    };
    const receipt = createReleaseBrowserTrafficReceipt(outputPath, metadata);
    receipt.record('https://jov.ie/listen/private-handle', true);
    receipt.record('https://jov.ie/private-handle', true);
    receipt.record('https://jov.ie/_next/image?url=private-image', false);
    receipt.record('https://jov.ie/api/px/?id=private-id', false);
    receipt.record('https://jov.ie/api/acquisition', false);
    receipt.record('https://assets.example.test/image.png', false);
    receipt.record('data:text/plain,private-data', false);
    receipt.write();

    createReleaseBrowserTrafficReceipt(outputPath, metadata).write();

    const contents = readFileSync(outputPath, 'utf8');
    expect(contents).not.toContain('private-');
    const rows = contents
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      schema: 'jovie.release-browser-traffic/v1',
      ...metadata,
      hosts: {
        'jov.ie': {
          requests: 5,
          navigationRequests: 2,
          meteredPaths: {
            '/_next/image': 1,
            '/api/px': 1,
            '/api/acquisition': 1,
          },
        },
        'assets.example.test': { requests: 1, navigationRequests: 0 },
      },
    });
    expect(Object.keys(rows[0].hosts)).toHaveLength(2);
    expect(rows[1].hosts).toEqual({});
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
