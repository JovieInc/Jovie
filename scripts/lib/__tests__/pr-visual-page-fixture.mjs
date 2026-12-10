const FOUNDER_DESCRIPTION =
  'Accounts created during the fixture window. Inspect underlying entities.';

export function pageFixture({
  missing = '',
  present = [],
  clicks = [],
  description = FOUNDER_DESCRIPTION,
  cardKind = 'revenue',
} = {}) {
  const locator = path => ({
    filter: () => locator(path),
    first: () => locator(path),
    locator: selector => locator(`${path}/${selector}`),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, options) =>
      locator(`${path}/${role}:${String(options?.name ?? '')}`),
    getByText: text => locator(`${path}/${String(text)}`),
    and: () => locator(path),
    evaluate: async () => description,
    getAttribute: async () => cardKind,
    scrollIntoViewIfNeeded: async () => {},
    waitFor: async () => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
    },
    count: async () =>
      present.some(fragment => path.includes(fragment)) ? 1 : 0,
    click: async () => {
      clicks.push(path);
    },
  });
  return locator('page');
}
