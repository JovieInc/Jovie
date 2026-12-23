'use strict';

/**
 * Marketing surfaces use sentence case for headings (.claude/rules/ui.md,
 * docs/design-system/DETAILS.md casing table). Enforced on /pricing first
 * (JOV-17938), then across the marketing tree (JOV-17945).
 */
const MARKETING_SURFACE_PATH_PATTERNS = [
  /\/app\/\(marketing\)\//,
  /\/components\/marketing\//,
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
