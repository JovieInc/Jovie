import { appendFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

interface ReleaseBrowserTrafficMetadata {
  sha: string | null;
  targetHost: string;
  routeIds: string[];
  expectedDeploymentId?: string;
  runsPerRoute?: number;
}

function emptyHostCounts() {
  return {
    requests: 0,
    navigationRequests: 0,
    meteredPaths: {
      '/_next/image': 0,
      '/api/px': 0,
      '/api/acquisition': 0,
    },
  };
}

/**
 * Records HTTP(S) attempts observed by Playwright, including redirects and
 * failed requests. CDN request totals and server-side calls require separate
 * evidence. Keep URLs, headers and bodies out of the artifact.
 */
export function createReleaseBrowserTrafficReceipt(
  outputPath: string,
  metadata: ReleaseBrowserTrafficMetadata
) {
  const hosts = new Map<string, ReturnType<typeof emptyHostCounts>>();

  return {
    record(rawUrl: string, isNavigation: boolean) {
      const url = new URL(rawUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return;

      const counts = hosts.get(url.hostname) ?? emptyHostCounts();
      hosts.set(url.hostname, counts);
      counts.requests += 1;
      if (isNavigation) counts.navigationRequests += 1;

      const path = url.pathname.replace(/\/+$/, '');
      if (path === '/_next/image') {
        counts.meteredPaths['/_next/image'] += 1;
      } else if (path === '/api/px') {
        counts.meteredPaths['/api/px'] += 1;
      } else if (path === '/api/acquisition') {
        counts.meteredPaths['/api/acquisition'] += 1;
      }
    },
    write() {
      const row = {
        schema: 'jovie.release-browser-traffic/v1',
        recordedAt: new Date().toISOString(),
        ...metadata,
        hosts: Object.fromEntries(hosts),
      };
      appendFileSync(outputPath, JSON.stringify(row) + '\n');
    },
  };
}

export async function launchReleaseMeasurementBrowser(
  baseUrl: string,
  routeIds: string[],
  runsPerRoute?: number
) {
  const receiptPath = process.env.RELEASE_BROWSER_TRAFFIC_RECEIPT_PATH;
  const receipt = receiptPath
    ? createReleaseBrowserTrafficReceipt(receiptPath, {
        sha: process.env.RELEASE_BROWSER_TRAFFIC_SHA ?? null,
        targetHost: new URL(baseUrl).hostname,
        routeIds,
        expectedDeploymentId: process.env.RELEASE_BROWSER_TRAFFIC_DEPLOYMENT_ID,
        runsPerRoute,
      })
    : undefined;

  const browser = await chromium.launch();
  if (receipt) {
    browser.on('context', context => {
      context.on('request', request => {
        receipt.record(request.url(), request.isNavigationRequest());
      });
    });
  }

  return {
    browser,
    async close() {
      try {
        await browser.close();
      } finally {
        try {
          receipt?.write();
        } catch {
          process.stderr.write(
            'Unable to write the release browser traffic receipt.\n'
          );
        }
      }
    },
  };
}
