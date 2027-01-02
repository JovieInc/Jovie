import { describe, expect, it } from 'vitest';
import {
  getSmartLinksPageWords,
  SMART_LINKS_DRAFT_COPY,
  SMART_LINKS_SHOW_DRAFTS,
} from './smartLinksPageCopy';

const APPROVED = {
  heroTitle: 'Hero title',
  heroSupport: 'Hero support',
  closingTitle: 'Closing title',
  closingSupport: 'Closing support',
};
const SERVICES = ['Spotify', 'Apple Music', 'YouTube Music', 'SoundCloud'];

describe('getSmartLinksPageWords', () => {
  it('keeps drafts off the live page', () => {
    expect(SMART_LINKS_SHOW_DRAFTS).toBe(false);
  });

  it('renders only approved words without drafts', () => {
    const words = getSmartLinksPageWords(APPROVED, SERVICES, false);
    expect(words.hero).toEqual({
      title: 'Hero title',
      support: 'Hero support',
    });
    expect(words.overTime).toEqual({
      title: 'One link, all the way to release day.',
    });
    expect(words.remembers).toEqual({ title: 'Jovie remembers their app.' });
    expect(words.everyRelease).toEqual({
      title: 'Every release gets its own link.',
    });
    expect(words.signUp).toBeNull();
    expect(words.closing).toEqual({
      title: 'Closing title',
      support: 'Closing support',
    });
  });

  it('adds the draft lines and the sign-up section with drafts', () => {
    const words = getSmartLinksPageWords(APPROVED, SERVICES, true);
    expect(words.hero.title).toBe(SMART_LINKS_DRAFT_COPY.hero.title);
    expect(words.hero.support).toBe(
      'Spotify, Apple Music, YouTube Music and more.'
    );
    expect(words.overTime.support).toBe(SMART_LINKS_DRAFT_COPY.overTimeSupport);
    expect(words.signUp).toEqual(SMART_LINKS_DRAFT_COPY.signUp);
    expect(words.remembers.support).toBe(
      SMART_LINKS_DRAFT_COPY.remembersSupport
    );
    expect(words.everyRelease.support).toBe(
      SMART_LINKS_DRAFT_COPY.everyReleaseSupport
    );
    expect(words.closing.title).toBe(SMART_LINKS_DRAFT_COPY.closing.title);
  });
});
