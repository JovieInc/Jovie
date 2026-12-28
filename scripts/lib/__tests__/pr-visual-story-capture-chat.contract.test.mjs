import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-review.mjs';

const CHAT = 'apps/web/components/jovie/components/';
const story = id => `/iframe.html?id=${id}&viewMode=story`;

describe('chat piece visual routing', () => {
  it.each([
    ['ChatFilm.tsx', 'jovie-chatfilm--default'],
    ['ChatFilm.stories.tsx', 'jovie-chatfilm--default'],
    ['ChatWelcomePage.tsx', 'jovie-chatwelcomepage--live'],
  ])('pictures %s from its own story, not the empty chat', (file, id) => {
    const routing = routeChangedFiles([CHAT + file]);
    expect(routing.routes).toEqual([story(id)]);
    expect(routing.missingCoverage).toBeUndefined();
  });
});
