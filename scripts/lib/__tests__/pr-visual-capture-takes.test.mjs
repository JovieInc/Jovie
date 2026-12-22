import { describe, expect, it } from 'vitest';
import { prepareLaunchCapture } from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';

const ROUTE = '/renders/surfaces/task-recording-takes';

/** What StudioTakesSheet renders for each take in the fixture. */
const RENDERED = {
  'Take 1': { enabled: true, pressed: 'true', keepers: 1 },
  'Take 2': { enabled: true, pressed: 'false', keepers: 1 },
  'Take 3': { enabled: false, pressed: 'false', keepers: 1 },
  'Take 4': { enabled: true, pressed: null, keepers: 0 },
};

function takesPage({ missing = '', changed = {} } = {}) {
  const takeAt = path => {
    const name = Object.keys(RENDERED).find(take => path.includes(take)) ?? '';
    return { ...RENDERED[name], ...changed[name] };
  };
  const locator = path => ({
    filter: ({ hasText }) => locator(`${path}/${hasText}`),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, { name = '' } = {}) => locator(`${path}/${role}:${name}`),
    getByText: text => locator(`${path}/${text}`),
    waitFor: async () => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
    },
    isEnabled: async () => takeAt(path).enabled,
    getAttribute: async () => takeAt(path).pressed,
    count: async () => takeAt(path).keepers,
  });
  return locator('page');
}

const capture = options => prepareLaunchCapture(takesPage(options), ROUTE);

describe('recording takes capture', () => {
  it('requires all takes decision states', async () => {
    expect(await capture()).toEqual({
      state: 'recording-takes-decision-states',
      decisionStates: ['kept', 'saved', 'saving', 'failed'],
      presentationOnly: true,
    });
  });

  it.each([
    'Take 1',
    'Take 2',
    'Take 3',
    'Take 4',
    'Saving…',
    "Didn't save",
    'Retry',
  ])('fails when %s is missing', async missing => {
    await expect(capture({ missing })).rejects.toThrow(`Missing ${missing}`);
  });

  it.each([
    ['Take 1', { pressed: 'false' }],
    ['Take 2', { pressed: 'true' }],
    ['Take 3', { enabled: true }],
    ['Take 3', { pressed: 'true' }],
    ['Take 4', { enabled: false }],
  ])('fails when %s shows %o', async (take, state) => {
    await expect(capture({ changed: { [take]: state } })).rejects.toThrow(
      `Incorrect take decision control state: ${take}`
    );
  });

  it('never shows an unsaved take as settled', async () => {
    await expect(
      capture({ changed: { 'Take 4': { keepers: 1 } } })
    ).rejects.toThrow('Unsaved take was shown as a settled choice');
  });

  it('rejects an empty shell PNG and accepts only its observed presentation state', async () => {
    const manifest = {
      routes: [ROUTE],
      viewports: { desktop: {} },
      captures: [
        {
          route: ROUTE,
          viewport: 'desktop',
          status: 'captured',
          path: 'actual.png',
        },
      ],
    };
    expect(validateCaptureManifest(manifest).ok).toBe(false);
    manifest.captures[0].observed = await capture();
    expect(validateCaptureManifest(manifest).ok).toBe(true);
    manifest.captures[0].observed.presentationOnly = false;
    expect(validateCaptureManifest(manifest).ok).toBe(false);
  });
});
