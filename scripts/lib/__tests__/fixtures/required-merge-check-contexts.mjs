/** Shared required merge check contexts for guard / admission fixtures. */
export const liveRequiredContexts = Object.freeze([
  'PR Ready',
  'Migration Guard',
  'Fork PR Gate',
  'PR Size Guard',
  'check-vercel-function-size',
  'Company guards',
  'Cross-Family Review Gate',
]);

export const greenStatuses = [
  { name: 'PR Ready', conclusion: 'SUCCESS' },
  { name: 'Migration Guard', conclusion: 'SUCCESS' },
  { name: 'Fork PR Gate', state: 'SUCCESS' },
  { name: 'PR Size Guard', state: 'SUCCESS' },
  { name: 'check-vercel-function-size', state: 'SUCCESS' },
  { name: 'Company guards', state: 'SUCCESS' },
  { name: 'Cross-Family Review Gate', state: 'SUCCESS' },
];
