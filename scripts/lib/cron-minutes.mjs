/**
 * Expand one cron field into its sorted values.
 * @param {string} field
 * @param {number} min
 * @param {number} max
 */
function expandField(field, min, max) {
  const values = new Set();
  for (const part of field.split(',')) {
    const [range, stepText] = part.split('/');
    const step = stepText === undefined ? 1 : Number(stepText);
    let lo = min;
    let hi = max;
    if (range !== '*') {
      const [a, b] = range.split('-').map(Number);
      lo = a;
      hi = b === undefined ? (stepText === undefined ? a : max) : b;
    }
    if (
      !Number.isInteger(step) ||
      step < 1 ||
      !Number.isInteger(lo) ||
      !Number.isInteger(hi) ||
      lo < min ||
      hi > max ||
      lo > hi
    ) {
      throw new Error(`unsupported cron field '${field}'`);
    }
    for (let value = lo; value <= hi; value += step) values.add(value);
  }
  return values;
}

/**
 * Minutes of the day (0..1439) at which a cron fires, ignoring the
 * day-of-month, month and weekday fields (those only thin the schedule).
 * @param {string} expression
 */
export function cronMinutesOfDay(expression) {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5)
    throw new Error(`cron '${expression}' needs 5 fields`);
  const minutes = expandField(fields[0], 0, 59);
  const hours = expandField(fields[1], 0, 23);
  const out = [];
  for (const hour of hours)
    for (const minute of minutes) out.push(hour * 60 + minute);
  return out.sort((a, b) => a - b);
}
