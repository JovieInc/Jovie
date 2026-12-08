module.exports = [
  // Preserve launch links shared before the public route was renamed.
  {
    source: '/drop/:token',
    destination: '/launch/:token',
    permanent: true,
  },
  // Legacy launch-campaign links now use the canonical, indexed pricing
  // page. Next.js preserves the original query string, including UTM
  // attribution, when a redirect destination does not supply one.
  {
    source: '/launch/pricing',
    destination: '/pricing',
    permanent: true,
  },
];
