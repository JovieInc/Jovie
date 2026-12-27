import {
  type CreatorRole,
  getPersonFactField,
  type PersonFactKey,
  type PersonFactUnit,
  type PersonFactValue,
} from './registry';
import { formatPersonFact } from './units';

export const ABOUT_FACT_ROLES = [
  'author',
  'model',
  'actor',
  'athlete',
  'founder',
] as const satisfies readonly CreatorRole[];

export type AboutFactRole = (typeof ABOUT_FACT_ROLES)[number];

export interface PublicPersonFact {
  readonly fieldKey: string;
  readonly value: PersonFactValue;
}

export interface AboutFacts {
  readonly roles: readonly string[] | null | undefined;
  readonly facts: readonly PublicPersonFact[];
  readonly unit: PersonFactUnit;
}

export interface AboutFactAction {
  readonly label: string;
  readonly href: string;
  readonly external: boolean;
}

export interface AboutDetail {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly secondary?: string;
  readonly href?: string;
}

export interface AboutLeadStat {
  readonly value: string;
  readonly label: string;
}

export interface AboutLeadRow {
  readonly title: string;
  readonly subtitle?: string;
}

export type AboutLead =
  | {
      readonly shape: 'title';
      readonly eyebrow: string;
      readonly title?: string;
      readonly subtitle?: string;
      readonly stats?: readonly AboutLeadStat[];
      readonly action?: AboutFactAction;
      readonly chips?: readonly string[];
      readonly chipsLabel?: string;
    }
  | {
      readonly shape: 'number';
      readonly eyebrow: string;
      readonly value: string;
    }
  | {
      readonly shape: 'list';
      readonly eyebrow: string;
      readonly rows: readonly AboutLeadRow[];
      /** Label for each row's action into the profile's contact route. */
      readonly contactActionLabel: string;
    };

export interface AboutContactRow {
  readonly key: string;
  readonly title: string;
  readonly subtitle: string;
}

export interface AboutRoleContent {
  readonly role: AboutFactRole;
  readonly lead: AboutLead | null;
  readonly details: readonly AboutDetail[];
  readonly contacts: readonly AboutContactRow[];
}

export function primaryAboutRole(
  roles: readonly string[] | null | undefined
): AboutFactRole | null {
  for (const role of roles ?? []) {
    const match = ABOUT_FACT_ROLES.find(candidate => candidate === role);
    if (match) return match;
  }
  return null;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function formatBirthDate(value: PersonFactValue): string | null {
  if (!('date' in value)) return null;
  const match = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(value.date);
  if (!match) return null;
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return null;
  const day = Number(match[3]);
  return match[1] === '-' || value.monthDayOnly
    ? `${month} ${day}`
    : `${month} ${day}, ${match[1]}`;
}

function withCentimetres(text: string): string {
  return /^\d+$/.test(text) ? `${text} cm` : text;
}

function displayValue(
  key: PersonFactKey,
  value: PersonFactValue,
  unit: PersonFactUnit
): { value: string; secondary?: string } | null {
  if (key === 'birth_date') {
    const date = formatBirthDate(value);
    return date ? { value: date } : null;
  }
  if (key === 'playing_age_range' && 'text' in value) {
    return { value: value.text.replace(/\s*[-–]\s*/, ' to ') };
  }
  if (key === 'dominant_side' && 'value' in value && !('system' in value)) {
    return {
      value: value.value.charAt(0).toUpperCase() + value.value.slice(1),
    };
  }
  const formatted = formatPersonFact(key, value, unit);
  if ('mm' in value) {
    return {
      value: withCentimetres(formatted.primary),
      secondary: formatted.secondary
        ? withCentimetres(formatted.secondary)
        : undefined,
    };
  }
  return formatted.primary.trim()
    ? {
        value: formatted.primary,
        secondary: formatted.secondary ?? undefined,
      }
    : null;
}

function listItems(value: PersonFactValue | undefined): string[] {
  if (!value) return [];
  if ('items' in value) return value.items.filter(item => item.trim());
  if ('text' in value) return value.text.trim() ? [value.text] : [];
  return [];
}

function textValue(value: PersonFactValue | undefined): string | null {
  return listItems(value)[0] ?? null;
}

function safeHttpUrl(value: PersonFactValue | undefined): string | null {
  const text = textValue(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

const DETAIL_LABELS: Partial<Record<PersonFactKey, string>> = {
  genres: 'Writes',
  bestseller_lists: 'Bestsellers',
  bust_chest: 'Bust',
  dress_size: 'Dress',
  suit_size: 'Suit',
  shoe_size: 'Shoes',
  hair_color: 'Hair',
  eye_color: 'Eyes',
  playing_age_range: 'Playing age',
  unions: 'Union',
  special_skills: 'Skills',
  team: 'Club',
  jersey_number: 'Number',
  birth_date: 'Born',
  birth_place: 'Born in',
  alumni_of: 'Studied at',
  press_mentions: 'Press',
};

const ROLE_DETAIL_KEYS: Record<AboutFactRole, readonly PersonFactKey[]> = {
  author: ['genres', 'awards', 'languages', 'bestseller_lists'],
  model: [
    'height',
    'divisions',
    'bust_chest',
    'waist',
    'hips',
    'inseam',
    'dress_size',
    'suit_size',
    'shoe_size',
    'hair_color',
    'eye_color',
  ],
  actor: [
    'playing_age_range',
    'height',
    'unions',
    'special_skills',
    'vocal_range',
    'hair_color',
    'eye_color',
    'imdb_url',
  ],
  athlete: [
    'team',
    'sport',
    'position',
    'league',
    'jersey_number',
    'dominant_side',
    'college',
    'height',
    'weight',
  ],
  founder: ['press_mentions'],
};

const COMMON_DETAIL_KEYS: readonly PersonFactKey[] = [
  'height',
  'birth_date',
  'birth_place',
  'nationality',
  'languages',
  'awards',
  'alumni_of',
];

function buildLead(
  role: AboutFactRole,
  facts: ReadonlyMap<string, PersonFactValue>
): AboutLead | null {
  switch (role) {
    case 'author': {
      const book = listItems(facts.get('books'))[0];
      return book
        ? { shape: 'title', eyebrow: 'Start here', title: book }
        : null;
    }
    case 'model': {
      const motherAgency = textValue(facts.get('mother_agency'));
      const rows: AboutLeadRow[] = [
        ...(motherAgency
          ? [{ title: motherAgency, subtitle: 'Mother agency' }]
          : []),
        ...listItems(facts.get('boards')).map(title => ({ title })),
      ];
      if (rows.length === 0) return null;
      return {
        shape: 'list',
        eyebrow: 'Where to book',
        rows,
        contactActionLabel: 'Book',
      };
    }
    case 'actor': {
      const reel = safeHttpUrl(facts.get('reel_url'));
      const accents = listItems(facts.get('accents'));
      if (!reel && accents.length === 0) return null;
      return {
        shape: 'title',
        eyebrow: reel ? 'Reel' : 'Accents',
        title: reel ? undefined : accents.join(', '),
        action: reel
          ? { label: 'Watch', href: reel, external: true }
          : undefined,
        chips: reel && accents.length > 0 ? accents : undefined,
        chipsLabel: reel && accents.length > 0 ? 'Accents' : undefined,
      };
    }
    case 'athlete': {
      const best = listItems(facts.get('personal_bests'))[0];
      return best
        ? { shape: 'number', eyebrow: 'Best result', value: best }
        : null;
    }
    case 'founder': {
      const company = listItems(facts.get('company'))[0];
      if (!company) return null;
      const foundedYear = textValue(facts.get('founded_year'));
      return {
        shape: 'title',
        eyebrow: 'Building now',
        title: company,
        subtitle: textValue(facts.get('title')) ?? undefined,
        stats: foundedYear
          ? [{ value: foundedYear, label: 'Started' }]
          : undefined,
      };
    }
  }
}

function buildDetails(
  role: AboutFactRole,
  facts: ReadonlyMap<string, PersonFactValue>,
  unit: PersonFactUnit
): AboutDetail[] {
  const details: AboutDetail[] = [];
  const seen = new Set<PersonFactKey>();
  for (const key of [...ROLE_DETAIL_KEYS[role], ...COMMON_DETAIL_KEYS]) {
    if (seen.has(key)) continue;
    seen.add(key);
    const value = facts.get(key);
    if (!value) continue;
    const label = DETAIL_LABELS[key] ?? getPersonFactField(key).label;
    if (key === 'imdb_url') {
      const href = safeHttpUrl(value);
      if (href) details.push({ key, label, value: 'IMDb', href });
      continue;
    }
    const display = displayValue(key, value, unit);
    if (display) details.push({ key, label, ...display });
  }
  if (role === 'athlete') {
    const otherBests = listItems(facts.get('personal_bests')).slice(1);
    if (otherBests.length > 0) {
      details.unshift({
        key: 'personal_bests',
        label: 'Other bests',
        value: otherBests.join(', '),
      });
    }
  }
  if (role === 'founder') {
    const before = listItems(facts.get('company')).slice(1);
    if (before.length > 0) {
      details.unshift({
        key: 'company',
        label: 'Before',
        value: before.join(', '),
      });
    }
  }
  return details;
}

function buildContacts(
  role: AboutFactRole,
  facts: ReadonlyMap<string, PersonFactValue>
): AboutContactRow[] {
  const rows: AboutContactRow[] = [];
  const literaryAgent = textValue(facts.get('literary_agent'));
  if (role === 'author' && literaryAgent) {
    rows.push({
      key: 'literary_agent',
      title: 'Literary agent',
      subtitle: literaryAgent,
    });
  }
  const representation = listItems(facts.get('representation'));
  if (representation.length > 0) {
    rows.push({
      key: 'representation',
      title: role === 'actor' ? 'Agent' : 'Representation',
      subtitle: representation.join(', '),
    });
  }
  return rows;
}

/**
 * Builds the role-specific About blocks (Lead, Details, Contact) from facts
 * that already passed through `getPublicPersonFacts`. Callers must never pass
 * on-request or private facts: this module renders whatever it receives.
 */
export function buildAboutRoleContent({
  roles,
  facts,
  unit,
}: AboutFacts): AboutRoleContent | null {
  const role = primaryAboutRole(roles);
  if (!role || facts.length === 0) return null;
  const byKey = new Map<string, PersonFactValue>();
  for (const fact of facts) byKey.set(fact.fieldKey, fact.value);
  const content: AboutRoleContent = {
    role,
    lead: buildLead(role, byKey),
    details: buildDetails(role, byKey, unit),
    contacts: buildContacts(role, byKey),
  };
  return content.lead || content.details.length || content.contacts.length
    ? content
    : null;
}
