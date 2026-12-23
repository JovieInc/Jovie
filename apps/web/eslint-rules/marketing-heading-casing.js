'use strict';

/**
 * Marketing surfaces use sentence case for headings (.claude/rules/ui.md,
 * docs/design-system/DETAILS.md casing table). Enforced on /pricing first
 * (JOV-17938); the rest of the marketing tree moves over as it is cleaned up.
 */
const MARKETING_SURFACE_PATH_PATTERNS = [
  /\/app\/\(marketing\)\/pricing\//,
  /\/components\/organisms\/PricingRecipeBody\.tsx$/,
];

/**
 * @param {string} filename
 */
function isMarketingSurfaceFile(filename) {
  const normalized = filename.replaceAll('\\', '/');
  return MARKETING_SURFACE_PATH_PATTERNS.some(pattern =>
    pattern.test(normalized)
  );
}

module.exports = { isMarketingSurfaceFile };
