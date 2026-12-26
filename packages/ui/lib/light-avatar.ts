const TAU = Math.PI * 2;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const LIGHT_AVATAR_HUES = ['blue', 'purple', 'pink'] as const;

export function hashId(id: string): number {
  let h = 2166136261;
  for (const c of id) {
    h ^= c.codePointAt(0) as number;
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

function random(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Linear interpolation keeps the field within vector tolerance while avoiding
// six transcendental calls per sample. The largest warp argument is < 8π.
const resolution = 16384;
const sine = Float64Array.from({ length: resolution + 1 }, (_, i) =>
  Math.sin((i * TAU) / resolution)
);
function sin(value: number) {
  const u = value * (resolution / TAU) + 4 * resolution;
  const i = u | 0;
  const j = i & (resolution - 1);
  return sine[j] + (sine[j + 1] - sine[j]) * (u - i);
}
const falloff = Float64Array.from(
  { length: resolution + 1 },
  (_, i) => (1 - i / resolution) ** 2.1
);
function decay(t: number) {
  const u = t * resolution;
  const i = u | 0;
  return falloff[i] + (falloff[i + 1] - falloff[i]) * (u - i);
}

type Field = (x: number, y: number) => number;

function makeField(seed: number): Field {
  const r = random(seed);
  const warps: [number, number, number, number][] = [];
  for (let i = 0; i < 3; i++) {
    warps.push([
      r() * TAU,
      r() * TAU,
      1.25 * (i + 1) * (0.85 + r() * 0.55),
      0.6 / (i + 1),
    ]);
  }
  const f = 0.55 + r() * 0.42;
  const phase = r();
  const angle = r() * TAU;
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const [[p0, q0, k0, m0], [p1, q1, k1, m1], [p2, q2, k2, m2]] = warps;
  return (x0, y0) => {
    let x = (x0 * c - y0 * n) * 0.85;
    let y = (x0 * n + y0 * c) * 0.85;
    x += m0 * sin(k0 * y + p0);
    y += m0 * sin(k0 * x + q0);
    x += m1 * sin(k1 * y + p1);
    y += m1 * sin(k1 * x + q1);
    x += m2 * sin(k2 * y + p2);
    y += m2 * sin(k2 * x + q2);
    let t = x * f + phase;
    t -= Math.floor(t);
    return decay(t) * smooth(0, 0.06, t) * (1 - 0.3 * Math.min(1, Math.abs(y)));
  };
}

// tone(x, y) for x and y in -1..1: 0 is dark, 1 is light
export function lightAvatar(id: string) {
  const h = hashId(id);
  let field: Field = () => 0;
  let exposure = 1;
  for (let k = 0; k < 8; k++) {
    field = makeField((h + k * 0x9e3779b9) | 0);
    let sum = 0,
      squares = 0,
      count = 0;
    for (let j = 0; j < 16; j++) {
      for (let i = 0; i < 16; i++) {
        const x = ((i + 0.5) / 16) * 2 - 1;
        const y = ((j + 0.5) / 16) * 2 - 1;
        if (x * x + y * y > 1) continue;
        const v = field(x, y);
        sum += v;
        squares += v * v;
        count++;
      }
    }
    const mean = sum / count;
    exposure = 0.24 / mean;
    if (
      Math.sqrt(squares / count - mean * mean) * exposure > 0.19 &&
      exposure < 1.9
    )
      break;
  }
  const white = 1 - Math.exp(-1.35 * 1.25);
  return {
    hue: LIGHT_AVATAR_HUES[h % 3],
    tone: (x: number, y: number) =>
      clamp(
        0.03 + (0.97 * (1 - Math.exp(-field(x, y) * exposure * 1.35))) / white
      ),
  };
}

type Hue = (typeof LIGHT_AVATAR_HUES)[number];

// OKLab coordinates of --color-accent-{blue,purple,pink}. The token parity
// test checks these at the middle stop without a computed-style read per row.
const accents = {
  blue: [0.71951494, -0.0806987, -0.14117545],
  purple: [0.59945723, 0.09475153, -0.20454128],
  pink: [0.66003653, 0.24995304, -0.06636757],
} as const;

function channel(linear: number) {
  return Math.round(
    255 *
      clamp(
        linear <= 0.0031308
          ? 12.92 * linear
          : 1.055 * linear ** (1 / 2.4) - 0.055
      )
  );
}

export function avatarColor(hue: Hue, tone: number) {
  const [light, a, b] = accents[hue];
  const chroma = Math.hypot(a, b);
  const k = tone <= 0.74 ? tone / 0.74 : (tone - 0.74) / 0.26;
  const L =
    tone <= 0.74 ? 0.24 + (light - 0.24) * k : light + (0.86 - light) * k;
  const scale =
    (tone <= 0.74
      ? 0.06 + (chroma - 0.06) * k ** 0.8
      : chroma + (0.1 - chroma) * k) / chroma;
  const l = (L + scale * (0.3963377774 * a + 0.2158037573 * b)) ** 3;
  const m = (L - scale * (0.1055613458 * a + 0.0638541728 * b)) ** 3;
  const s = (L - scale * (0.0894841775 * a + 1.291485548 * b)) ** 3;
  return [
    channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ] as const;
}

function linear(value: number) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function palette(hue: Hue) {
  let cap = 0;
  const colors = Array.from({ length: 256 }, (_, i) => {
    const [r, g, b] = avatarColor(hue, i / 255);
    const luminance =
      0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    if (1.05 / (0.05 + luminance) >= 4.6) cap = i / 255;
    return [r, g, b, 255];
  });
  const packed = new Uint32Array(Uint8Array.from(colors.flat()).buffer);
  return { colors, cap, packed };
}
const palettes = {
  blue: palette('blue'),
  purple: palette('purple'),
  pink: palette('pink'),
};

export function avatarBase(seed: string) {
  const hue = LIGHT_AVATAR_HUES[hashId(seed) % 3];
  return 'rgb(' + palettes[hue].colors[0].slice(0, 3).join(' ') + ')';
}

const cache = new Map<string, Uint8ClampedArray<ArrayBuffer>>();
export function avatarPixels(seed: string, size: number, initials: boolean) {
  const key = JSON.stringify([seed, size, initials]);
  const hit = cache.get(key);
  if (hit) return hit;
  const { hue, tone } = lightAvatar(seed);
  const { cap, packed } = palettes[hue];
  const pixels = new Uint8ClampedArray(size * size * 4);
  const rgba = new Uint32Array(pixels.buffer);
  for (let j = 0; j < size; j++) {
    const y = ((j + 0.5) * 2) / size - 1;
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) * 2) / size - 1;
      const d2 = x * x + y * y;
      if (d2 > 1 + 4 / size) continue;
      let v = tone(x, y);
      if (initials) {
        const w = 1 - smooth(0.62, 0.98, Math.sqrt(d2));
        v = v * (1 - w) + w * cap * (1 - Math.exp(-v / cap));
      }
      rgba[j * size + i] = packed[Math.round(v * 255)];
    }
  }
  if (cache.size >= 256) cache.delete(cache.keys().next().value ?? '');
  cache.set(key, pixels);
  return pixels;
}

const placeholder =
  /^(?:visitor|(?:promo |sms |email )?subscriber|spotify listener|customer|anonymous(?: user)?|audience member|unknown(?: investor)?|user|me|\?)$/i;
export function hasAvatarName(name: string | null | undefined) {
  const value = name?.trim() ?? '';
  return (
    /\p{L}/u.test(value) && !value.includes('@') && !placeholder.test(value)
  );
}
