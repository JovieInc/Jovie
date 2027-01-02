const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/;

function syntheticHeaders(source = 'playwright') {
  return { 'x-synthetic-monitoring': source };
}

// Standalone Playwright launches do not inherit the test runner's config.
// Mark by default when the target is selected later (page.goto).
function syntheticBrowser(options = {}) {
  if (options.baseURL && LOCAL_HOST.test(new URL(options.baseURL).hostname)) {
    return options;
  }
  return {
    ...options,
    extraHTTPHeaders: {
      ...options.extraHTTPHeaders,
      ...syntheticHeaders(options.extraHTTPHeaders?.['x-synthetic-monitoring']),
    },
  };
}

module.exports = { syntheticBrowser, syntheticHeaders };
