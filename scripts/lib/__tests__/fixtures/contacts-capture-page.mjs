export function createContactsCapturePage({
  rowMode = 'list',
  heights = [44, 44],
  rowHeightSamples = [heights],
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
  let rowSample = 0;
  const measureRows = () =>
    rowHeightSamples[Math.min(rowSample++, rowHeightSamples.length - 1)].map(
      height => ({ getBoundingClientRect: () => ({ height }) })
    );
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
    evaluate: async (measure, arg) =>
      measure(
        {
          getBoundingClientRect: () => ({
            left: 0,
            right: toolbarWidth,
            width: toolbarWidth,
            height: 80,
          }),
          scrollWidth: toolbarScrollWidth,
          querySelectorAll: selector =>
            selector === 'tbody tr.system-b-table-row-height'
              ? measureRows()
              : [0, 1, 2].map(index => ({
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
        },
        arg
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
