import { describe, expect, it } from 'vitest';
import { JOVIE_BRAND_PACK } from './fixtures/jovie-brand-pack';
import { JOVIE_TEST_BRIEF } from './fixtures/jovie-test-brief';
import {
  AD_SIZES,
  type BrandPack,
  type CampaignBrief,
  InvalidBriefError,
  renderAdSlides,
  renderPage,
  validateBrief,
} from './index';

const DOG_PACK: BrandPack = {
  ...JOVIE_BRAND_PACK,
  name: 'Dogwatch',
  accent: '#5E6AD2',
  photoPool: ['a-1', 'a-2', 'b-1', 'b-2'],
  button: { label: 'Request early access', hrefKind: 'waitlist' },
  facts: ['photo-log'],
  endSlide: { ...JOVIE_BRAND_PACK.endSlide, text: 'Dogwatch' },
};

const DOG_BRIEF: CampaignBrief = {
  id: 'dogwatch-test',
  brand: 'Dogwatch',
  who: 'People with a dog',
  moment: 'Morning',
  lost: 'Their own record',
  opposite: 'A record of you',
  outcome: 'You see yourself change',
  headline: ['Your dog has', 'a better record', 'than you.'],
  facts: ['photo-log'],
  slides: [
    {
      kind: 'record',
      photo: 0,
      time: '7:02 AM',
      lines: [{ label: 'Subject', value: 'Your dog' }],
    },
    {
      kind: 'record',
      photo: 1,
      time: '7:03 AM',
      lines: [{ label: 'Subject', value: 'Your dog' }],
    },
    {
      kind: 'record',
      photo: null,
      time: null,
      lines: [{ label: 'Subject', value: 'You' }],
    },
    { kind: 'message' },
    { kind: 'end' },
  ],
  page: {
    sections: [
      { id: 'log', heading: 'Photo log', body: 'Take a photo each morning.' },
    ],
  },
  button: { label: 'Request early access', hrefKind: 'waitlist' },
  rotation: [
    {
      id: 'a',
      label: 'Dog A',
      photos: [
        { id: 'a-1', src: '/a-1.jpg', alt: 'Dog A' },
        { id: 'a-2', src: '/a-2.jpg', alt: 'Dog A' },
      ],
    },
    {
      id: 'b',
      label: 'Dog B',
      photos: [
        { id: 'b-1', src: '/b-1.jpg', alt: 'Dog B' },
        { id: 'b-2', src: '/b-2.jpg', alt: 'Dog B' },
      ],
    },
  ],
};

const codes = (brief: CampaignBrief, pack: BrandPack) =>
  validateBrief(brief, pack).map(error => error.code);

describe('campaign engine', () => {
  it('renders two different brands from the same code', () => {
    expect(validateBrief(JOVIE_TEST_BRIEF, JOVIE_BRAND_PACK)).toEqual([]);
    expect(validateBrief(DOG_BRIEF, DOG_PACK)).toEqual([]);
    const jovie = renderAdSlides(JOVIE_TEST_BRIEF, JOVIE_BRAND_PACK);
    const dog = renderAdSlides(DOG_BRIEF, DOG_PACK);
    expect(jovie).toHaveLength(4);
    expect(dog).toHaveLength(5);
    expect(jovie.at(-1)).toContain('>Jovie<');
    expect(dog.at(-1)).toContain('>Dogwatch<');
    expect(renderPage(JOVIE_TEST_BRIEF, JOVIE_BRAND_PACK).headline).toBe(
      'One link. Every service.'
    );
  });

  it('renders every placement', () => {
    for (const size of AD_SIZES) {
      const [first] = renderAdSlides(DOG_BRIEF, DOG_PACK, { size: size.key });
      expect(first).toContain(`width:${size.width}px;height:${size.height}px`);
    }
  });

  it('editing the headline changes both the ad message and the page headline', () => {
    const edited: CampaignBrief = {
      ...DOG_BRIEF,
      headline: ['Your dog', 'kept a log.'],
    };
    const slides = renderAdSlides(edited, DOG_PACK);
    const message = slides.find(slide =>
      slide.includes('data-slide="message"')
    );
    expect(message).toContain('>Your dog<');
    expect(message).toContain('>kept a log.<');
    expect(message).not.toContain('better record');
    expect(renderPage(edited, DOG_PACK).headline).toBe('Your dog kept a log.');
  });

  it('refuses a brief that claims a fact the brand cannot claim', () => {
    const untrue: CampaignBrief = {
      ...DOG_BRIEF,
      facts: ['photo-log', 'ai-body-scan'],
    };
    expect(codes(untrue, DOG_PACK)).toEqual(['unknown-fact']);
    expect(() => renderAdSlides(untrue, DOG_PACK)).toThrow(InvalidBriefError);
    expect(() => renderPage(untrue, DOG_PACK)).toThrow(InvalidBriefError);
  });

  it('refuses slide or page text the pack claims check rejects', () => {
    const claimy: CampaignBrief = {
      ...DOG_BRIEF,
      page: {
        sections: [
          { id: 'log', heading: 'Guaranteed results', body: 'Join 10k users.' },
        ],
      },
    };
    expect(codes(claimy, DOG_PACK)).toEqual([
      'claim-violation',
      'claim-violation',
    ]);
  });

  it('keeps the end slide owned by the brand pack', () => {
    const custom = {
      ...DOG_BRIEF,
      slides: [
        ...DOG_BRIEF.slides.slice(0, -1),
        { kind: 'end', text: 'Buy now' },
      ],
    } as unknown as CampaignBrief;
    expect(codes(custom, DOG_PACK)).toEqual(['end-customised']);
    expect(() => renderAdSlides(custom, DOG_PACK)).toThrow(InvalidBriefError);
  });

  it('caps message length and size and record lines', () => {
    const long: CampaignBrief = {
      ...DOG_BRIEF,
      slides: [
        {
          kind: 'record',
          photo: 0,
          time: null,
          lines: [1, 2, 3, 4].map(n => ({ label: `L${n}`, value: 'v' })),
        },
        { kind: 'message', lines: ['a', 'b', 'c', 'd'], sizePct: 0.12 },
        { kind: 'message' },
        { kind: 'end' },
      ],
    };
    expect(codes(long, DOG_PACK)).toEqual([
      'record-too-long',
      'message-too-long',
      'message-too-large',
    ]);
  });

  it('requires the final message slide to read the headline', () => {
    const drift: CampaignBrief = {
      ...DOG_BRIEF,
      slides: [{ kind: 'message', lines: ['Something else'] }, { kind: 'end' }],
    };
    expect(codes(drift, DOG_PACK)).toContain('final-message-not-headline');
  });

  it('uses only the selected variant photos', () => {
    const b = renderAdSlides(DOG_BRIEF, DOG_PACK, { variantIndex: 1 }).join('');
    expect(b).toContain('/b-1.jpg');
    expect(b).not.toContain('/a-');
  });

  it('refuses photos outside the pack pool and buttons the pack does not offer', () => {
    const stray: CampaignBrief = {
      ...DOG_BRIEF,
      button: { label: 'Download', hrefKind: 'app-store' },
      rotation: [
        {
          id: 'c',
          label: 'C',
          photos: [
            { id: 'c-1', src: '/c.jpg', alt: '' },
            { id: 'c-2', src: '/c2.jpg', alt: '' },
          ],
        },
      ],
    };
    expect(codes(stray, DOG_PACK)).toEqual([
      'photo-not-allowed',
      'photo-not-allowed',
      'button-not-allowed',
    ]);
  });

  it('keeps every style attribute intact', () => {
    for (const html of renderAdSlides(DOG_BRIEF, DOG_PACK)) {
      for (const [, style] of html.matchAll(/style="([^"]*)"/g))
        expect(style).not.toMatch(/(?:^|;)\s*[a-z-]+:\s*$/);
      expect(html).not.toMatch(/font-family:"/);
    }
    const [message] = renderAdSlides(DOG_BRIEF, DOG_PACK).slice(3);
    expect(message).toMatch(/style="[^"]*font-size:95\.04px[^"]*"/);
  });

  it('escapes brief text', () => {
    const html: CampaignBrief = { ...DOG_BRIEF, headline: ['<b>hi</b>'] };
    expect(renderAdSlides(html, DOG_PACK).join('')).toContain(
      '&lt;b&gt;hi&lt;/b&gt;'
    );
  });
});
