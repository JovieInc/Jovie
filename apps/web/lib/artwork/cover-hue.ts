const BINS = 24;
const BIN_DEGREES = 360 / BINS;
/** Mean chroma (0..1) below which a cover counts as black and white. */
const MIN_MEAN_CHROMA = 0.04;
const SAMPLE_SIZE = 24;

/**
 * The strongest hue in RGBA pixels, in degrees, or null for a cover with no
 * real colour. Pixels vote by chroma, so white borders and black areas do not
 * wash the answer out; the winning bin and its neighbours are then averaged.
 */
export function dominantHue(rgba: ArrayLike<number>): number | null {
  const weights = new Array<number>(BINS).fill(0);
  let total = 0;
  const pixels = Math.floor(rgba.length / 4);
  for (let i = 0; i < pixels * 4; i += 4) {
    const r = (rgba[i] ?? 0) / 255;
    const g = (rgba[i + 1] ?? 0) / 255;
    const b = (rgba[i + 2] ?? 0) / 255;
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (chroma === 0) continue;
    let sector: number;
    if (max === r) sector = ((g - b) / chroma + 6) % 6;
    else if (max === g) sector = (b - r) / chroma + 2;
    else sector = (r - g) / chroma + 4;
    const bin = Math.floor((sector * 60) / BIN_DEGREES) % BINS;
    weights[bin] = (weights[bin] ?? 0) + chroma;
    total += chroma;
  }
  if (pixels === 0 || total / pixels < MIN_MEAN_CHROMA) return null;

  const at = (bin: number) => weights[(bin + BINS) % BINS] ?? 0;
  const spread = (bin: number) => at(bin - 1) + at(bin) + at(bin + 1);
  let peak = 0;
  for (let bin = 1; bin < BINS; bin++) {
    if (spread(bin) > spread(peak)) peak = bin;
  }
  const lean = (at(peak + 1) - at(peak - 1)) / spread(peak);
  return Math.round(((peak + 0.5 + lean) * BIN_DEGREES + 360) % 360);
}

/**
 * Hue of a loaded cover image. Null when the pixels cannot be read (a cover
 * served from another origin taints the canvas) or the cover has no colour.
 */
export function readCoverHue(image: HTMLImageElement): number | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    return dominantHue(
      context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data
    );
  } catch {
    return null;
  }
}
