/** @param {string} value */
function isCanonicalBase64(value) {
  return (
    value.length > 0 &&
    Buffer.from(value, 'base64').toString('base64') === value
  );
}

/**
 * Count one bounded batch of a single protected field. A legacy shape is only
 * a candidate for authentication, and an unknown shape is unsafe to rewrite.
 * Callers must account for unavailable fields separately from empty batches.
 * @param {Iterable<string | null>} values
 */
export function countLegacyPiiFormats(values) {
  const counts = {
    total: 0,
    absent: 0,
    empty: 0,
    legacyCiphertextCandidate: 0,
    plaintextOrUnrecognized: 0,
  };

  for (const value of values) {
    counts.total += 1;
    if (value === null) {
      counts.absent += 1;
      continue;
    }
    if (value === '') {
      counts.empty += 1;
      continue;
    }

    const parts = value.split(':');
    const [iv = '', authTag = ''] = parts;
    // The legacy writer emits canonical Base64 for a 16-byte IV and tag.
    if (
      parts.length === 3 &&
      iv.length === 24 &&
      authTag.length === 24 &&
      parts.every(isCanonicalBase64) &&
      Buffer.from(iv, 'base64').length === 16 &&
      Buffer.from(authTag, 'base64').length === 16
    ) {
      counts.legacyCiphertextCandidate += 1;
    } else {
      counts.plaintextOrUnrecognized += 1;
    }
  }

  return counts;
}
