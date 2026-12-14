/** Mulberry32 with a caller-supplied unsigned 32-bit seed. */
export function seededRandom(seed: number): () => number {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('seed must be an unsigned 32-bit integer');
  }

  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
}

/** Marsaglia–Tsang sampler for a unit-scale gamma with shape >= 1. */
function gamma(shape: number, random: () => number): number {
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  while (true) {
    const normal =
      Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    const root = 1 + c * normal;
    if (root <= 0) continue;

    const v = root ** 3;
    const u = 1 - random();
    if (Math.log(u) < normal ** 2 / 2 + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }
}

export function sampleBeta(alpha: number, beta: number, random: () => number) {
  const x = gamma(alpha, random);
  return x / (x + gamma(beta, random));
}

export function validateCounts(successes: number, trials: number) {
  if (
    !Number.isSafeInteger(successes) ||
    !Number.isSafeInteger(trials) ||
    successes < 0 ||
    successes > trials
  ) {
    throw new RangeError(
      'expected integer counts with 0 <= successes <= trials'
    );
  }
}

/** Exact Beta(1+s, 1+n-s) tail via the binomial CDF at successes.
 * Evaluate the smaller tail directly using binomial symmetry.
 */
export function probabilityAtLeast(
  successes: number,
  trials: number,
  rate: number
) {
  validateCounts(successes, trials);
  const n = trials + 1;
  if (successes >= n * rate) {
    return 1 - binomialLowerTail(n, n - successes - 1, 1 - rate);
  }
  return binomialLowerTail(n, successes, rate);
}

function binomialLowerTail(n: number, k: number, p: number) {
  let logMass = k * Math.log(p) + (n - k) * Math.log1p(-p);
  for (let i = 1; i <= k; i++) logMass += Math.log((n - i + 1) / i);

  let mass = Math.exp(logMass);
  let total = mass;
  for (let i = k; i > 0 && mass > Number.EPSILON * total; i--) {
    mass *= (i / (n - i + 1)) * ((1 - p) / p);
    total += mass;
  }
  return total;
}
