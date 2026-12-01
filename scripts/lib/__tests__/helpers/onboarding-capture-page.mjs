/**
 * @param {{
 *   missing?: string,
 *   stale?: boolean,
 *   query?: string,
 *   width?: number,
 *   catalog?: string,
 *   decoded?: boolean,
 *   previewState?: string,
 *   activeStep?: string,
 *   phase?: string,
 *   peekVisible?: boolean,
 *   profileMounted?: boolean,
 *   previewWidth?: number,
 *   clearDraftOnClose?: boolean,
 *   clipped?: string,
 *   titleFits?: boolean,
 *   profileFillsWidth?: boolean,
 *   viewportFits?: boolean,
 *   conversationScrolls?: boolean,
 *   focusReturned?: boolean,
 * }} [options]
 */
export function capturePage({
  missing = '',
  stale = false,
  query = '',
  width = 1440,
  catalog = '1',
  decoded = true,
  previewState = 'empty',
  activeStep,
  phase = 'open',
  peekVisible,
  profileMounted = previewState === 'ready',
  previewWidth = 380,
  clearDraftOnClose = false,
  clipped = '',
  titleFits = true,
  profileFillsWidth = true,
  viewportFits = true,
  conversationScrolls = true,
  focusReturned = true,
} = {}) {
  const actions = [];
  let value = query;
  let fontSize = '';
  let drawerPhase = phase;
  const locator = path => ({
    actions,
    viewportSize: () => ({ width, height: 900 }),
    first: () => locator(path),
    elementHandle: async () => ({}),
    locator: selector => locator(`${path}/${selector}`),
    getAttribute: async name =>
      name === 'data-catalog-releases' ? catalog : previewState,
    getByRole: (role, options) => locator(`${path}/${role}:${options?.name}`),
    getByTestId: id => locator(`${path}/${id}`),
    getByText: text => locator(`${path}/${text}`),
    waitFor: async () => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
      if (path.includes('/onboarding-profile-rail') && !profileMounted)
        throw new Error('Unconfirmed profile rail is not mounted');
      const expectedStep = path.match(/data-active-step="([^"]+)"/)?.[1];
      if (
        expectedStep &&
        expectedStep !==
          (activeStep ?? (previewState === 'ready' ? 'claim' : 'find'))
      )
        throw new Error(
          `Onboarding fixture did not represent the ${expectedStep} step`
        );
      if (path.includes('data-rail-phase="open"') && drawerPhase !== 'open')
        throw new Error('Profile drawer has not settled');
      if (path.includes('data-rail-phase="closed"') && drawerPhase !== 'closed')
        throw new Error('Profile drawer did not close');
    },
    inputValue: async () => value,
    fill: async next => {
      value = next;
      actions.push({ fill: next });
    },
    click: async () => {
      actions.push({ click: path });
      if (path.includes('Open Profile Preview')) drawerPhase = phase;
    },
    isEnabled: async () => true,
    press: async key => {
      actions.push({ key });
    },
    focus: async () => {
      actions.push({ focus: path });
    },
    scrollIntoViewIfNeeded: async () => {
      actions.push({ scroll: path });
    },
    boundingBox: async () => ({ width: previewWidth, height: 900 }),
    isVisible: async () =>
      path.includes('Open Profile Preview')
        ? (peekVisible ?? (width < 1024 || fontSize === '32px'))
        : true,
    count: async () =>
      path.includes('onboarding-profile-rail') ||
      path.includes('onboarding-profile-peek-strip')
        ? Number(profileMounted)
        : Number(stale),
    evaluate: async (callback, next) => {
      if (callback.name === 'readViewportFit') return viewportFits;
      if (path === 'page/html') {
        if (next === undefined) return fontSize;
        fontSize = next;
        actions.push({ fontSize });
        return;
      }
      if (callback.name === 'readUnclipped')
        return {
          visible: !clipped || !path.includes(clipped),
          textFits: titleFits,
        };
      if (callback.name === 'readPreviewWidth') return profileFillsWidth;
      if (callback.name === 'readPreviewFocus') return focusReturned;
      if (callback.name === 'readScrollRegion')
        return { height: 400, contentHeight: conversationScrolls ? 1200 : 400 };
      return callback({
        decode: async () => {},
        complete: true,
        naturalWidth: decoded ? 640 : 0,
      });
    },
  });
  return {
    ...locator('page'),
    keyboard: {
      press: async key => {
        actions.push({ key });
        if (key === 'Escape') drawerPhase = 'closed';
        if (clearDraftOnClose) value = '';
      },
    },
    waitForFunction: async (_callback, { atEnd }) => {
      actions.push({ scrollEnd: atEnd });
    },
  };
}
