export const CREATOR_ROLES = [
  'artist',
  'model',
  'actor',
  'athlete',
  'author',
  'founder',
  'podcaster',
  'creator',
] as const;
export const PERSON_FACT_VISIBILITIES = [
  'public',
  'on_request',
  'private',
] as const;
export const PERSON_FACT_UNIT_SYSTEMS = ['imperial', 'metric'] as const;
export const SIZE_SYSTEMS = ['US', 'UK', 'EU', 'IT'] as const;

export type CreatorRole = (typeof CREATOR_ROLES)[number];
export type PersonFactVisibility = (typeof PERSON_FACT_VISIBILITIES)[number];
export type PersonFactUnit = (typeof PERSON_FACT_UNIT_SYSTEMS)[number];
export type PersonFactValue =
  | { mm: number }
  | { g: number }
  | { value: string; system: (typeof SIZE_SYSTEMS)[number] }
  | { date: string; monthDayOnly: boolean }
  | { text: string }
  | { items: string[] }
  | { value: string };

type Validation =
  | { kind: 'length'; min: number; max: number; feet?: boolean }
  | { kind: 'mass'; min: number; max: number }
  | { kind: 'size' | 'text'; maxLength: number; pattern?: RegExp }
  | { kind: 'list'; maxItems: number; maxLength: number }
  | { kind: 'date'; min: string; max: string }
  | { kind: 'enum'; options: readonly string[] };

type Mapping = { property: string } | { additionalProperty: string };
type Field = Validation & {
  label: string;
  labelOptions?: readonly string[];
  roles: readonly CreatorRole[];
  schemaOrg: Mapping;
  defaultVisibility: Readonly<
    Partial<Record<CreatorRole, PersonFactVisibility>>
  >;
};

const property = (property: string): Mapping => ({ property });
const text = { kind: 'text', maxLength: 200 } as const;
const list = { kind: 'list', maxItems: 25, maxLength: 200 } as const;
const url = {
  kind: 'text',
  maxLength: 2048,
  pattern: /^https?:\/\/[^\s/]+/i,
} as const;
const size = { kind: 'size', maxLength: 24 } as const;

function field(
  label: string,
  roles: readonly CreatorRole[],
  validation: Validation,
  schemaOrg: Mapping = { additionalProperty: label },
  visibility: PersonFactVisibility = 'private',
  overrides: Partial<Record<CreatorRole, PersonFactVisibility>> = {}
): Field {
  const defaultVisibility: Partial<Record<CreatorRole, PersonFactVisibility>> =
    {};
  for (const role of roles)
    defaultVisibility[role] = overrides[role] ?? visibility;
  return { label, roles, ...validation, schemaOrg, defaultVisibility };
}

const all = CREATOR_ROLES;
const model = ['model'] as const;
const actor = ['actor'] as const;
const athlete = ['athlete'] as const;
const author = ['author'] as const;
const founder = ['founder'] as const;
const modelActor = ['model', 'actor'] as const;
const modelStat = (label: string, validation: Validation) =>
  field(label, model, validation, undefined, 'on_request');
const length = (min: number, max: number) =>
  ({ kind: 'length', min, max }) as const;

export const PERSON_FACT_FIELDS = {
  height: field(
    'Height',
    all,
    { ...length(500, 2600), feet: true },
    property('height'),
    'private',
    {
      model: 'public',
      athlete: 'public',
    }
  ),
  birth_date: field(
    'Birth date',
    all,
    { kind: 'date', min: '0001-01-01', max: '9999-12-31' },
    property('birthDate')
  ),
  birth_place: field('Birthplace', all, text, property('birthPlace')),
  hometown: field('Hometown', all, text, property('homeLocation')),
  nationality: field('Nationality', all, text, property('nationality')),
  languages: field('Languages', all, list, property('knowsLanguage')),
  representation: field('Representation', all, list, property('affiliation')),
  alumni_of: field('Alumni of', all, list, property('alumniOf')),
  awards: field('Awards', all, list, property('award')),
  bust_chest: {
    ...modelStat('Bust / Chest', length(300, 2500)),
    labelOptions: ['Bust', 'Chest'],
  },
  waist: modelStat('Waist', length(250, 2500)),
  hips: modelStat('Hips', length(300, 2500)),
  inseam: modelStat('Inseam', length(200, 1500)),
  dress_size: modelStat('Dress size', size),
  suit_size: modelStat('Suit size', size),
  shoe_size: modelStat('Shoe size', size),
  hair_color: field('Hair color', modelActor, text, undefined, 'private', {
    model: 'on_request',
  }),
  eye_color: field('Eye color', modelActor, text, undefined, 'private', {
    model: 'on_request',
  }),
  divisions: field('Divisions', model, list),
  mother_agency: field('Mother agency', model, text, property('affiliation')),
  boards: field('Boards', model, list, property('affiliation')),
  playing_age_range: field('Playing age range', actor, {
    kind: 'text',
    maxLength: 7,
    pattern: /^\d{1,3}(?:[-–]\d{1,3})?$/,
  }),
  unions: field('Unions', actor, list, property('memberOf')),
  accents: field('Accents', actor, list),
  special_skills: field('Special skills', actor, list, property('knowsAbout')),
  vocal_range: field('Vocal range', actor, text),
  reel_url: field('Reel', actor, url, property('subjectOf')),
  imdb_url: field('IMDb', actor, url, property('sameAs')),
  headshots: field('Headshots', actor, list, property('image')),
  weight: field(
    'Weight',
    athlete,
    { kind: 'mass', min: 1000, max: 700000 },
    property('weight')
  ),
  sport: field('Sport', athlete, text),
  position: field('Position', athlete, text),
  team: field('Team', athlete, text, property('memberOf')),
  jersey_number: field('Jersey number', athlete, {
    kind: 'text',
    maxLength: 3,
    pattern: /^\d{1,3}$/,
  }),
  league: field('League', athlete, text),
  dominant_side: field('Dominant side', athlete, {
    kind: 'enum',
    options: ['left', 'right', 'both'],
  }),
  college: field('College', athlete, text, property('alumniOf')),
  personal_bests: field('Personal bests', athlete, list),
  books: field('Books', author, list, property('subjectOf')),
  genres: field('Genres', author, list, property('knowsAbout')),
  literary_agent: field(
    'Literary agent',
    author,
    text,
    property('affiliation')
  ),
  bestseller_lists: field('Bestseller lists', author, list),
  company: field('Company', founder, list, property('worksFor')),
  title: field('Title', founder, text, property('jobTitle')),
  founded_year: field('Founded year', founder, {
    kind: 'text',
    maxLength: 4,
    pattern: /^[1-9]\d{3}$/,
  }),
  press_mentions: field('Press mentions', founder, list, property('subjectOf')),
} satisfies Record<string, Field>;

export type PersonFactKey = keyof typeof PERSON_FACT_FIELDS;

export function getPersonFactField(key: string): Field {
  if (!Object.hasOwn(PERSON_FACT_FIELDS, key)) {
    throw new TypeError(`Unknown person fact: ${key}`);
  }
  return PERSON_FACT_FIELDS[key as PersonFactKey];
}
