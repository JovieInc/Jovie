import { normalizeCatalogName } from './catalog-names';

const labels = [
  ['remix', /\b(?:re[\s-]?mix(?:ed)?|mix by)\b/u],
  ['live', /^(?:\d{4} )?live(?:$|[\s,])|^recorded live\b/u],
  ['acoustic', /\b(?:acoustic|unplugged)\b/u],
  [
    'cover',
    /^(?:cover(?: version| by .+)?|tribute(?: version| to .+)?|originally performed by .+)$/u,
  ],
  ['karaoke', /\b(?:karaoke|sing[\s-]?along|backing track)\b/u],
  ['instrumental', /\binstrumental\b/u],
  ['sped_up', /\b(?:sped[\s-]?up|speed[\s-]?up|nightcore)\b/u],
  ['slowed', /\b(?:slowed(?:[\s-]?down)?|slow[\s-]?reverb)\b/u],
  ['radio_edit', /\bradio[\s-]?(?:edit|mix|version)\b/u],
  ['extended', /\bextended\b/u],
  ['deluxe', /\b(?:deluxe|expanded|bonus track|anniversary)\b/u],
  ['remaster', /\bre[\s-]?master(?:ed)?\b/u],
  ['clean', /^clean(?:$|[\s-])|^censored\b/u],
  ['explicit', /^explicit(?:$|[\s-])|^uncensored\b/u],
  ['demo', /^(?:\d{4} )?demo(?:$|[\s,])/u],
] as const;

type Facet = (typeof labels)[number][0];
export type CatalogVersion = 'studio' | Facet;

function finalQualifier(
  title: string
): { value: string; start: number } | null {
  const bracket = /\s*[\[(]([^[\]()]+)[\])]\s*$/u.exec(title);
  if (bracket?.[1]) return { value: bracket[1], start: bracket.index };
  const dash = [...title.matchAll(/\s+[-–—]\s+/gu)].at(-1);
  return dash
    ? { value: title.slice(dash.index + dash[0].length), start: dash.index }
    : null;
}
const featured = /^(?:feat(?:uring)?|ft)\.?\s+(.+)$/iu;
const region =
  /^(?:(japan(?:ese)?|korea(?:n)?|uk|us|european|international|global) (?:edition|version)|(?:edition|version) (japan|korea|uk|us))$/u;
const derivativeArtist =
  /\b(?:karaoke(?: version| tribe| band| crew)|tribute (?:to|band|project)|(?:karaoke|tribute)$)/u;

export interface CatalogVersionInput {
  readonly title: string;
  readonly artist: string;
  readonly artists?: readonly string[];
  readonly artistAliases?: readonly string[];
  readonly versionLabel?: string;
  readonly advisory?: 'clean' | 'explicit';
}

export function classifyCatalogVersion(input: CatalogVersionInput) {
  let title = input.title.normalize('NFKC').trim();
  const facets = new Set<CatalogVersion>();
  const details = new Map<Facet, string>();
  const guests: string[] = [];
  let editionRegion: string | undefined;

  function addLabel(value: string): boolean {
    const label = value
      .toLowerCase()
      .trim()
      .replace(/^[\[(](.+)[\])]$/u, '$1');
    const guest = featured.exec(label)?.[1];
    if (guest) {
      guests.unshift(guest);
      return true;
    }
    const territory = region.exec(normalizeCatalogName(label));
    if (territory) {
      editionRegion = (territory[1] ?? territory[2])
        ?.replace(/^japanese$/, 'japan')
        .replace(/^korean$/, 'korea');
      return true;
    }
    const found = labels.filter(([, pattern]) => pattern.test(label));
    for (const [facet] of found) {
      facets.add(facet);
      const detail = normalizeCatalogName(
        label
          .replace(
            /\b(?:version|edit|mix|remix|live|at|from|edition|remaster(?:ed)?)\b/gu,
            ''
          )
          .trim()
      );
      if (detail && ['live', 'remix', 'remaster'].includes(facet)) {
        details.set(facet, detail);
      }
    }
    return (
      found.length > 0 || /^(?:studio|original)(?: version| mix)?$/u.test(label)
    );
  }

  for (
    let suffix = finalQualifier(title);
    suffix;
    suffix = finalQualifier(title)
  ) {
    if (!addLabel(suffix.value)) break;
    title = title.slice(0, suffix.start).trim();
  }
  const guest = /\s+((?:feat(?:uring)?|ft)\.?\s+.+)$/iu.exec(title);
  if (guest?.[1] && addLabel(guest[1])) title = title.slice(0, guest.index);
  if (input.versionLabel) addLabel(input.versionLabel);
  if (input.advisory) facets.add(input.advisory);
  for (const name of [input.artist, ...(input.artists ?? [])]) {
    const normalized = normalizeCatalogName(name);
    if (derivativeArtist.test(normalized)) {
      facets.add(normalized.includes('karaoke') ? 'karaoke' : 'cover');
    }
  }
  if ([...facets].every(facet => facet === 'clean' || facet === 'explicit')) {
    facets.add('studio');
  }
  return { title, facets, details, guests, editionRegion };
}

export function catalogVersionsAgree(
  query: ReturnType<typeof classifyCatalogVersion>,
  candidate: ReturnType<typeof classifyCatalogVersion>
): boolean {
  if (query.editionRegion !== candidate.editionRegion) return false;
  if (candidate.facets.has('clean') && candidate.facets.has('explicit'))
    return false;
  for (const facet of ['clean', 'explicit'] as const) {
    if (query.facets.has(facet) && !candidate.facets.has(facet)) return false;
    const opposite = facet === 'clean' ? 'explicit' : 'clean';
    if (query.facets.has(facet) && candidate.facets.has(opposite)) return false;
  }
  for (const [facet] of labels) {
    if (facet === 'clean' || facet === 'explicit') continue;
    if (query.facets.has(facet) !== candidate.facets.has(facet)) return false;
    const detail = query.details.get(facet);
    if (detail && detail !== candidate.details.get(facet)) return false;
  }
  return true;
}
