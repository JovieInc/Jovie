import { describe, expect, it } from 'vitest';
import { parseEnrichmentStepCtaIntent } from '@/lib/chat/onboarding-script/enrichment-cta-intent';

describe('parseEnrichmentStepCtaIntent', () => {
  it('opens the social panel for Instagram/TikTok chip mirrors', () => {
    for (const text of [
      'Add Instagram / TikTok',
      'add instagram / tiktok',
      'instagram / tiktok',
      'add instagram and tiktok',
      'add social',
      'social links',
      'please add social media',
    ]) {
      expect(parseEnrichmentStepCtaIntent(text)).toEqual({
        kind: 'open-social',
      });
    }
  });

  it('notes Instagram for single-platform free-text', () => {
    for (const text of [
      'add instagram',
      'Instagram',
      'my instagram',
      'instagram link',
      'add instagram please',
      'instagram.',
    ]) {
      expect(parseEnrichmentStepCtaIntent(text)).toEqual({
        kind: 'platform',
        platform: 'instagram',
      });
    }
  });

  it('notes TikTok for single-platform free-text', () => {
    for (const text of [
      'add tiktok',
      'TikTok',
      'my tiktok',
      'tiktok profile',
      'add tiktok please',
    ]) {
      expect(parseEnrichmentStepCtaIntent(text)).toEqual({
        kind: 'platform',
        platform: 'tiktok',
      });
    }
  });

  it('accepts whole-message Instagram / TikTok profile URLs', () => {
    expect(
      parseEnrichmentStepCtaIntent('https://www.instagram.com/daftpunk')
    ).toEqual({
      kind: 'social-url',
      platform: 'instagram',
      url: 'https://www.instagram.com/daftpunk',
    });
    expect(
      parseEnrichmentStepCtaIntent('https://www.tiktok.com/@daftpunk')
    ).toEqual({
      kind: 'social-url',
      platform: 'tiktok',
      url: 'https://www.tiktok.com/@daftpunk',
    });
  });

  it('rejects unrelated chat and non-enrichment URLs', () => {
    expect(parseEnrichmentStepCtaIntent('keep this handle')).toBeNull();
    expect(parseEnrichmentStepCtaIntent('continue with google')).toBeNull();
    expect(parseEnrichmentStepCtaIntent('save my spot')).toBeNull();
    expect(
      parseEnrichmentStepCtaIntent('what about instagram ads?')
    ).toBeNull();
    expect(
      parseEnrichmentStepCtaIntent('I post on tiktok sometimes')
    ).toBeNull();
    expect(
      parseEnrichmentStepCtaIntent('https://www.youtube.com/@daftpunk')
    ).toBeNull();
    expect(parseEnrichmentStepCtaIntent('')).toBeNull();
  });
});
