/** Required GitHub status contexts for native merge queue admission. */
export const REQUIRED_MERGE_STATUSES = Object.freeze([
  'PR Ready',
  'Migration Guard',
  'Fork PR Gate',
  'PR Size Guard',
  'check-vercel-function-size',
  'Company guards',
  'Cross-Family Review Gate',
]);
