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

const SCREEN = { width: 390, height: 844 };
const SHEET = { x: 38, y: 38, width: 314, height: 768 };
const LIST = { x: 54, y: 330, width: 282, height: 420 };
const CONTROL = { x: 240, y: 340, width: 90, height: 28 };

function takesPage({ missing = '', changed = {}, sheet = SHEET } = {}) {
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
    boundingBox: async () => {
      if (path.endsWith('/teleprompter-studio-takes')) return sheet;
      if (path.endsWith('/list:')) return LIST;
      return { ...CONTROL, ...takeAt(path).box };
    },
  });
  return { ...locator('page'), viewportSize: () => SCREEN };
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

  it.each([
    ['Take 1', 'Keeper', { x: 341 }],
    ['Take 2', 'Mark Keeper', { x: 260 }],
    ['Take 3', 'Mark Keeper', { x: 20 }],
    ['Take 4', 'Retry', { y: 740 }],
  ])('fails when %s pushes %s out of view', async (take, name, box) => {
    await expect(capture({ changed: { [take]: { box } } })).rejects.toThrow(
      `${take} pushes ${name} out of view`
    );
  });

  it.each([
    ['left', { x: -32, width: 384 }],
    ['right', { width: 384 }],
    ['bottom', { height: 844 }],
  ])('fails when the %s of the sheet is off screen', async (_edge, box) => {
    await expect(capture({ sheet: { ...SHEET, ...box } })).rejects.toThrow(
      'Takes sheet is cut off by the screen edge'
    );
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
