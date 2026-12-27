export function createContactsCapturePage({
  rowMode = 'compact',
  heights = [40, 40],
  mobileCount = 3,
  loaded = true,
  matchingRail = true,
  authenticated = true,
  railPhase = 'open',
  toolbarWidth = 390,
  toolbarScrollWidth = toolbarWidth,
  tabWidth = 88,
  tabLabelWidth = 64,
} = {}) {
  const events = [];
  const railWaits = [];
  const locator = path => ({
    filter: options =>
      locator(`${path}:${options.hasText ? 'loaded' : 'filtered'}`),
    first: () => locator(path),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: role => locator(`${path}/${role}`),
    locator: selector => locator(`${path}/${selector}`),
    getByText: text => locator(`${path}/match:${text}`),
    innerText: async () => 'Priya Anand',
    click: async () => events.push('select-existing-contact'),
    getAttribute: async name =>
      name === 'data-table-row-mode' ? rowMode : null,
    count: async () => mobileCount,
    evaluate: async measure =>
      measure({
        getBoundingClientRect: () => ({
          left: 0,
          right: toolbarWidth,
          width: toolbarWidth,
          height: 80,
        }),
        scrollWidth: toolbarScrollWidth,
        querySelectorAll: () =>
          [0, 1, 2].map(index => ({
            getBoundingClientRect: () => ({
              left: index * tabWidth,
              right: (index + 1) * tabWidth,
            }),
            querySelector: () => ({
              getBoundingClientRect: () => ({
                left: index * tabWidth + 12,
                right: index * tabWidth + 12 + tabLabelWidth,
                width: tabLabelWidth,
              }),
            }),
          })),
      }),
    evaluateAll: async measure =>
      measure(
        heights.map(height => ({
          getBoundingClientRect: () => ({ height }),
        }))
      ),
    waitFor: async options => {
      if (!authenticated && path.includes('contacts-workspace'))
        throw new Error('Authenticated Contacts workspace unavailable');
      if (!loaded && path.includes('contacts-toolbar-count'))
        throw new Error('Contacts data unavailable');
      if (!matchingRail && path.includes('match:'))
        throw new Error('Selected contact detail missing');
      if (
        path.includes('[aria-label="Contact details"][data-rail-phase="open"]')
      ) {
        railWaits.push(options);
        if (railPhase !== 'open')
          throw new Error(`Contact details still ${railPhase}`);
      }
      events.push(path);
    },
  });
  return { page: locator('page'), events, railWaits };
}
