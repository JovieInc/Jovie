/**
 * Lighthouse sends an ordinary phone user agent, so a run against our own site
 * must say it is a test or it counts as a fan (JOV-16049). Other sites never
 * receive the header.
 *
 * @param {string} url
 * @returns {string[]}
 */
export function syntheticLighthouseArgs(url) {
  return new URL(url).hostname === 'jov.ie'
    ? ['--extra-headers={"x-synthetic-monitoring":"lighthouse"}']
    : [];
}
