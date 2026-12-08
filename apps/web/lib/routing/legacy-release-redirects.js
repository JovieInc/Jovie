const legacyReleaseRedirects = [
  {
    source: '/app/releases',
    destination: '/app/library?view=releases',
  },
  {
    source: '/app/dashboard/releases',
    destination: '/app/library?view=releases',
  },
  {
    source: '/app/dashboard/releases/:releaseId/tasks',
    destination: '/app/releases/:releaseId/tasks',
  },
];

module.exports = { legacyReleaseRedirects };
