import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { BASE_URL } from '@/constants/app';
import { parseWhatsNewFeed } from '@/lib/whats-new';
import { GET } from '../whats-new.json/route';
import ChangelogReleasePage, { generateStaticParams } from './page';

it('heads every published What’s new URL with its displayed update title', async () => {
  const feed = parseWhatsNewFeed(await (await GET()).json());
  if (!feed?.entries.length) throw new Error('Expected published updates');
  const routes = await generateStaticParams();
  for (const entry of feed.entries) {
    expect(entry.url).toBe(
      `${BASE_URL}/changelog/${encodeURIComponent(entry.id)}`
    );
    const params = { version: entry.id };
    expect(routes).toContainEqual(params);
    const view = render(
      await ChangelogReleasePage({ params: Promise.resolve(params) })
    );
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe(
      entry.title
    );
    view.unmount();
  }
});
