import assert from 'node:assert/strict';
import {
  CONTACTS_INSIGHTS_CAPTURE_ROUTE,
  seedInsights,
} from '../../../../.github/scripts/pr-visual-contacts-insights-capture.mjs';

export const insightsOptions = {
  route: CONTACTS_INSIGHTS_CAPTURE_ROUTE,
  baseUrl: 'http://127.0.0.1:3100',
  mode: 'secretless-synthetic',
  persona: 'creator-ready',
  sourceSha: 'a'.repeat(40),
};
export const analyticsUrl = `${insightsOptions.baseUrl}/api/dashboard/analytics`;

export function installFixture(
  page,
  { route, baseUrl, persona, sourceSha, mode }
) {
  return seedInsights(page, new URL(route, baseUrl), persona, sourceSha, mode);
}

/** @param {string} outcome @param {{ missingText?: string }} [options] */
export function insightsCapturePage(outcome, { missingText } = {}) {
  const visible = [];
  const expectText = (text, { exact }) => {
    assert.equal(exact, true);
    return {
      waitFor: async () => {
        assert.notEqual(text, missingText, `Expected visible text: ${text}`);
        visible.push(text);
      },
    };
  };
  const workspace = {
    waitFor: async () => {},
    locator: selector => {
      assert.match(selector, /:not\(\[data-analytics-outcome="loading"\]\)/);
      return { waitFor: async () => {}, getAttribute: async () => outcome };
    },
    getByText: expectText,
    getByTestId: () => ({ getByText: expectText }),
    getByRole: role => {
      assert.equal(role, 'listitem');
      return { filter: () => ({ getByText: expectText }) };
    },
  };
  return {
    visible,
    page: {
      getByTestId: () => ({ filter: () => ({ first: () => workspace }) }),
      getByText: expectText,
    },
  };
}

export const otherAnalyticsUrls = [
  `${analyticsUrl}?view=full&range=30d`,
  `${analyticsUrl}?view=traffic&range=7d`,
  `${analyticsUrl}?view=full&range=7d&refresh=1`,
  `${analyticsUrl}?view=full&range=7d&range=7d`,
  `${analyticsUrl}?view=full`,
  `${analyticsUrl}/other?view=full&range=7d`,
  'http://127.0.0.1:4000/api/dashboard/analytics?range=7d&view=full',
  'https://jov.ie/api/dashboard/analytics?range=7d&view=full',
];
export const otherInsightsTargets = [
  { route: '/app/contacts' },
  { route: '/app/contacts?tab=insights&q=synthetic' },
  { baseUrl: 'https://jov.ie' },
  { mode: 'served' },
  { persona: 'admin' },
];
