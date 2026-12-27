/**
 * Temporary next.config hops for `/you` and `/u` (JOV-17949).
 * CommonJS so next.config can require this module. Proxy owns the same hop
 * at request time; this list covers every capitalisation of the two aliases.
 */

function claimAliasCaseVariants(word) {
  const chars = [...word];
  return Array.from({ length: 1 << chars.length }, (_, mask) =>
    chars
      .map((char, index) => (mask & (1 << index) ? char.toUpperCase() : char))
      .join('')
  );
}

const claimAliasRedirects = ['you', 'u'].flatMap(alias =>
  claimAliasCaseVariants(alias).map(source => ({
    source: `/${source}`,
    destination: '/claim',
    permanent: false,
  }))
);

module.exports = { claimAliasRedirects };
