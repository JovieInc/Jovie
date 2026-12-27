import { describe, expect, it } from 'vitest';
import {
  buildAboutRoleContent,
  type PublicPersonFact,
  primaryAboutRole,
} from './about';

const fact = (fieldKey: string, value: PublicPersonFact['value']) => ({
  fieldKey,
  value,
});

const build = (
  roles: string[],
  facts: PublicPersonFact[],
  options: { unit?: 'imperial' | 'metric' } = {}
) =>
  buildAboutRoleContent({
    roles,
    facts,
    unit: options.unit ?? 'imperial',
  });

describe('primaryAboutRole', () => {
  it('takes the first supported role in the owner order', () => {
    expect(primaryAboutRole(['artist', 'model', 'actor'])).toBe('model');
    expect(primaryAboutRole(['artist', 'podcaster'])).toBeNull();
    expect(primaryAboutRole(null)).toBeNull();
  });
});

describe('buildAboutRoleContent', () => {
  it('is absent without a supported role or without facts', () => {
    expect(build(['artist'], [fact('height', { mm: 1778 })])).toBeNull();
    expect(build(['model'], [])).toBeNull();
  });

  it('builds an author lead, details and literary agent contact', () => {
    const content = build(
      ['author'],
      [
        fact('books', { items: ['The Long Blue Hour', 'Second Book'] }),
        fact('genres', { items: ['Literary fiction'] }),
        fact('awards', { items: ['Nordlys Prize', 'Island Fiction Award'] }),
        fact('languages', { items: ['Norwegian', 'English'] }),
        fact('literary_agent', { text: 'Studio Nord, worldwide' }),
      ]
    );
    expect(content?.lead).toEqual({
      shape: 'title',
      eyebrow: 'Start here',
      title: 'The Long Blue Hour',
    });
    expect(content?.details.map(d => [d.label, d.value])).toEqual([
      ['Writes', 'Literary fiction'],
      ['Awards', 'Nordlys Prize, Island Fiction Award'],
      ['Languages', 'Norwegian, English'],
    ]);
    expect(content?.contacts).toEqual([
      {
        key: 'literary_agent',
        title: 'Literary agent',
        subtitle: 'Studio Nord, worldwide',
      },
    ]);
  });

  it('shows model measurements owner unit first with a Book row action', () => {
    const facts = [
      fact('mother_agency', { text: 'Atelier Nord, Paris' }),
      fact('boards', { items: ['Harlow Board, New York'] }),
      fact('height', { mm: 1778 }),
      fact('divisions', { items: ['Fashion', 'Commercial'] }),
      fact('shoe_size', { value: '8.5', system: 'US' }),
    ];
    const imperial = build(['model'], facts);
    expect(imperial?.lead).toEqual({
      shape: 'list',
      eyebrow: 'Where to book',
      rows: [
        { title: 'Atelier Nord, Paris', subtitle: 'Mother agency' },
        { title: 'Harlow Board, New York' },
      ],
      contactActionLabel: 'Book',
    });
    expect(imperial?.details[0]).toEqual({
      key: 'height',
      label: 'Height',
      value: `5'10"`,
      secondary: '178 cm',
    });
    expect(imperial?.details.map(d => d.label)).toEqual([
      'Height',
      'Divisions',
      'Shoes',
    ]);
    expect(build(['model'], facts, { unit: 'metric' })?.details[0]).toEqual({
      key: 'height',
      label: 'Height',
      value: '178 cm',
      secondary: `5'10"`,
    });
  });

  it('builds an actor reel action with accents and safe links only', () => {
    const content = build(
      ['actor'],
      [
        fact('reel_url', { text: 'https://vimeo.com/123' }),
        fact('accents', { items: ['Glasgow', 'London'] }),
        fact('playing_age_range', { text: '28-38' }),
        fact('unions', { items: ['Equity'] }),
        fact('imdb_url', { text: 'https://www.imdb.com/name/nm1/' }),
        fact('representation', { items: ['Marlow House, London'] }),
      ]
    );
    expect(content?.lead).toMatchObject({
      shape: 'title',
      eyebrow: 'Reel',
      action: { label: 'Watch', href: 'https://vimeo.com/123', external: true },
      chips: ['Glasgow', 'London'],
    });
    expect(content?.details).toEqual([
      { key: 'playing_age_range', label: 'Playing age', value: '28 to 38' },
      { key: 'unions', label: 'Union', value: 'Equity' },
      {
        key: 'imdb_url',
        label: 'IMDb',
        value: 'IMDb',
        href: 'https://www.imdb.com/name/nm1/',
      },
    ]);
    expect(content?.contacts[0]).toMatchObject({ title: 'Agent' });
  });

  it('shows an athlete best as plain text with other bests in details', () => {
    const content = build(
      ['athlete'],
      [
        fact('personal_bests', {
          items: ['100 m freestyle 52.81', '50 m 24.60'],
        }),
        fact('team', { text: 'Bergen Swim Club' }),
        fact('dominant_side', { value: 'left' }),
      ]
    );
    expect(content?.lead).toEqual({
      shape: 'number',
      eyebrow: 'Best result',
      value: '100 m freestyle 52.81',
    });
    expect(content?.details.map(d => [d.label, d.value])).toEqual([
      ['Other bests', '50 m 24.60'],
      ['Club', 'Bergen Swim Club'],
      ['Dominant side', 'Left'],
    ]);
  });

  it('builds a founder company lead with the founding year', () => {
    const content = build(
      ['founder'],
      [
        fact('company', { items: ['Fjordgrid', 'Lumen Post'] }),
        fact('title', { text: 'Founder and CEO' }),
        fact('founded_year', { text: '2021' }),
        fact('press_mentions', { items: ['The Northern Ledger'] }),
      ]
    );
    expect(content?.lead).toEqual({
      shape: 'title',
      eyebrow: 'Building now',
      title: 'Fjordgrid',
      subtitle: 'Founder and CEO',
      stats: [{ value: '2021', label: 'Started' }],
    });
    expect(content?.details.map(d => [d.label, d.value])).toEqual([
      ['Before', 'Lumen Post'],
      ['Press', 'The Northern Ledger'],
    ]);
  });

  it('formats a public birthday without the year when the owner hides it', () => {
    const content = build(
      ['author'],
      [fact('birth_date', { date: '--02-29', monthDayOnly: true })]
    );
    expect(content?.details).toEqual([
      { key: 'birth_date', label: 'Born', value: 'February 29' },
    ]);
  });

  it('drops a reel that is not an http link', () => {
    expect(
      build(['actor'], [fact('reel_url', { text: 'javascript:alert(1)' })])
    ).toBeNull();
  });
});
