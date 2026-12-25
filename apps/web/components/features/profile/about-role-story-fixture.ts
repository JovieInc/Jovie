import {
  type AboutRoleContent,
  buildAboutRoleContent,
  type PublicPersonFact,
} from '@/lib/profile/person-facts/about';

const fact = (
  fieldKey: string,
  value: PublicPersonFact['value']
): PublicPersonFact => ({ fieldKey, value });

const CONTACT_HREF = '/maellefenwick?mode=contact';

function content(roles: string[], facts: PublicPersonFact[]): AboutRoleContent {
  const built = buildAboutRoleContent({ roles, facts, unit: 'imperial' });
  if (!built) throw new Error('Story fixture must produce role content');
  return built;
}

export const ABOUT_ROLE_STORY_CONTACT_HREF = CONTACT_HREF;

export const ABOUT_ROLE_STORY_CONTENT = {
  author: content(
    ['author'],
    [
      fact('books', { items: ['The Long Blue Hour'] }),
      fact('genres', { items: ['Literary fiction'] }),
      fact('awards', { items: ['Nordlys Prize', 'Island Fiction Award'] }),
      fact('languages', { items: ['Norwegian', 'English'] }),
      fact('literary_agent', { text: 'Studio Nord, worldwide' }),
    ]
  ),
  model: content(
    ['model'],
    [
      fact('mother_agency', { text: 'Atelier Nord, Paris' }),
      fact('boards', {
        items: ['Harlow Board, New York', 'Studio Quattro, Milan'],
      }),
      fact('height', { mm: 1778 }),
      fact('divisions', { items: ['Fashion', 'Commercial'] }),
    ]
  ),
  actor: content(
    ['actor'],
    [
      fact('reel_url', { text: 'https://example.com/reel' }),
      fact('accents', { items: ['Glasgow', 'London', 'Dublin'] }),
      fact('playing_age_range', { text: '28-38' }),
      fact('height', { mm: 1854 }),
      fact('unions', { items: ['Equity'] }),
      fact('special_skills', { items: ['Fencing', 'piano', 'sailing'] }),
      fact('representation', { items: ['Marlow House, London'] }),
    ]
  ),
  athlete: content(
    ['athlete'],
    [
      fact('personal_bests', {
        items: ['52.81 s, 100 m freestyle', '24.60 s, 50 m freestyle'],
      }),
      fact('team', { text: 'Bergen Swim Club' }),
      fact('sport', { text: 'Swimming' }),
    ]
  ),
  founder: content(
    ['founder'],
    [
      fact('company', { items: ['Fjordgrid', 'Lumen Post, sold in 2019'] }),
      fact('title', { text: 'Tells a village when power is cheapest.' }),
      fact('founded_year', { text: '2021' }),
      fact('press_mentions', { items: ['The Northern Ledger, December'] }),
    ]
  ),
  longContent: content(
    ['model'],
    [
      fact('mother_agency', {
        text: 'Atelier Nord International Model Management and Creative Representation, Paris',
      }),
      fact('divisions', {
        items: [
          'Fashion',
          'Commercial',
          'Fitness',
          'Parts',
          'Editorial campaigns across Northern Europe and North America',
        ],
      }),
      fact('representation', {
        items: [
          'Harlow Board Worldwide Talent and Booking Representation, New York and Los Angeles',
        ],
      }),
    ]
  ),
} as const;
