import { describe, expect, it } from 'vitest';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';

const ROUTE = '/renders/surfaces/document-editor';
const TITLE = 'Deep End launch film';

function pageFixture({
  missing = '',
  title = TITLE,
  revisions = ['R1 2d ago', 'R2 5h ago', 'R3 20m ago'],
  deadEnd = false,
  edited = false,
} = {}) {
  const locator = path => ({
    filter: () => locator(path),
    first: () => locator(path),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, options) =>
      locator(`${path}/${role}:${String(options?.name ?? '')}`),
    getByText: text => locator(`${path}/${String(text)}`),
    waitFor: async () => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
    },
    inputValue: async () => title,
    allInnerTexts: async () => revisions,
    count: async () =>
      (deadEnd && !path.includes('Unsaved changes')) ||
      (edited && path.includes('Unsaved changes'))
        ? 1
        : 0,
  });
  return locator('page');
}

describe('document editor capture producer', () => {
  it('requires the open script, its meta line and every revision', async () => {
    const observed = await prepareAppFixtureCapture(pageFixture(), ROUTE);
    expect(observed).toEqual({
      state: 'document-editor-script-open',
      title: TITLE,
      revisions: ['R1', 'R2', 'R3'],
      presentationOnly: true,
    });
    expect(hasAppFixtureCaptureState(ROUTE, observed)).toBe(true);
    expect(hasLaunchCaptureState(ROUTE, observed)).toBe(true);
    expect(
      hasLaunchCaptureState(ROUTE, { ...observed, revisions: ['R1', 'R3'] })
    ).toBe(false);
  });

  it('fails when the editor is missing a part or opened the wrong document', async () => {
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ missing: 'document-meta-line' }),
        ROUTE
      )
    ).rejects.toThrow('Missing document-meta-line');
    await expect(
      prepareAppFixtureCapture(pageFixture({ title: 'Other' }), ROUTE)
    ).rejects.toThrow('Document editor opened the wrong document');
    await expect(
      prepareAppFixtureCapture(
        pageFixture({ revisions: ['R1 2d ago', 'R3 20m ago'] }),
        ROUTE
      )
    ).rejects.toThrow('Document version strip is missing a revision');
    await expect(
      prepareAppFixtureCapture(pageFixture({ deadEnd: true }), ROUTE)
    ).rejects.toThrow('Document editor rendered dead-end copy');
    await expect(
      prepareAppFixtureCapture(pageFixture({ edited: true }), ROUTE)
    ).rejects.toThrow('Document editor opened a saved revision as edited');
  });
});
