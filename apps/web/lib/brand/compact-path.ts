/**
 * Rewrites an absolute `M L H V C Z` outline with relative commands rounded to
 * a tenth of a unit. Every point rounds from its original position, so errors
 * never add up. Header logos are inlined in each prerendered page, where this
 * takes a third off the outline.
 */
export function compactPath(path: string): string {
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let compact = '';
  let previous = '';
  for (const [, command, args] of path.matchAll(/([MLHVCZ])([^MLHVCZ]*)/g)) {
    // Whole tenths keep the arithmetic exact.
    const to = (args.match(/-?[\d.]+/g) ?? []).map(n =>
      Math.round(Number(n) * 10)
    );
    let values: number[];
    if (command === 'Z') {
      values = [];
      x = startX;
      y = startY;
    } else if (command === 'H') {
      values = [to[0] - x];
      x = to[0];
    } else if (command === 'V') {
      values = [to[0] - y];
      y = to[0];
    } else {
      values =
        command === 'M' ? to : to.map((n, i) => n - (i % 2 === 0 ? x : y));
      x = to[to.length - 2];
      y = to[to.length - 1];
      if (command === 'M') {
        startX = x;
        startY = y;
      }
    }
    const letter = command === 'M' ? 'M' : command.toLowerCase();
    // A repeated command drops its letter; "0.5" is written ".5".
    compact +=
      `${letter === previous ? ' ' : letter}${values.map(n => n / 10).join(' ')}`
        .replaceAll(' -', '-')
        .replace(/(^|[^\d.])0\./g, '$1.');
    previous = letter;
  }
  return compact;
}
