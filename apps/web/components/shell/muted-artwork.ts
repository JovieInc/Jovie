function hue(red: number, green: number, blue: number) {
  const max = Math.max(red, green, blue);
  const range = max - Math.min(red, green, blue);
  if (!range) return 0;
  if (max === red) return (((green - blue) / range + 6) % 6) / 6;
  if (max === green) return ((blue - red) / range + 2) / 6;
  return ((red - green) / range + 4) / 6;
}

function accent(hex: string) {
  const rgb = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
  return { rgb, hue: hue(rgb[0], rgb[1], rgb[2]) };
}

function cutoff(histogram: Uint32Array, remaining: number, step: number) {
  let index = step > 0 ? 0 : 255;
  while (remaining >= histogram[index]) {
    remaining -= histogram[index];
    index += step;
  }
  return index;
}

/** Auto-contrast visible pixels only. The table composites the result at 68%. */
export function muteArtwork(data: Uint8ClampedArray, tokens: string[]) {
  const palette = tokens.map(accent);
  const histogram = new Uint32Array(256);
  const gray = new Uint8ClampedArray(data.length / 4);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    gray[i / 4] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    histogram[gray[i / 4]]++;
    count++;
  }
  if (!count) return;
  const low = cutoff(histogram, count * 0.01, 1);
  const high = cutoff(histogram, count * 0.01, -1);

  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const saturation = max ? 1 - Math.min(r, g, b) / max : 0;
    const h = hue(r, g, b);
    let nearest = palette[0];
    let distance = 0.11;
    for (const color of palette) {
      const delta = Math.abs(h - color.hue);
      const d = Math.min(delta, 1 - delta);
      if (d < distance) {
        nearest = color;
        distance = d;
      }
    }
    const weight = (1 - distance / 0.11) * Math.min(1, saturation * 1.6);
    const value = gray[i / 4];
    const light =
      high > low
        ? Math.max(0, Math.min(1, (value - low) / (high - low)))
        : value / 255;
    for (let channel = 0; channel < 3; channel++) {
      data[i + channel] =
        light * 255 * (1 - weight) +
        nearest.rgb[channel] * (0.25 + 0.9 * light) * weight;
    }
  }
}
