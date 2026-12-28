import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { BASE_URL } from '@/constants/domains';
import { SidebarLinkInput } from '@/features/dashboard/organisms/profile-contact-sidebar/SidebarLinkInput';
import { ProfileCompactTemplate } from '@/features/profile/templates/ProfileCompactTemplate';
import { FetchError } from '@/lib/queries/fetch';
import * as fixture from '@/tests/fixtures/artist-websites';
import type { LegacySocialLink } from '@/types/db';

function ArtistWebsites() {
  const [links, setLinks] = useState<LegacySocialLink[]>([]);
  const [preview, setPreview] = useState(false);
  if (preview) {
    return (
      <ProfileCompactTemplate
        mode='profile'
        artist={fixture.artist}
        contacts={[]}
        socialLinks={links}
        viewerCountryCode='CA'
        allowFanCapture={false}
        enableDynamicEngagement={false}
      />
    );
  }
  return (
    <div className='mx-auto max-w-sm space-y-4 p-4'>
      <h1 className='text-lg font-semibold'>{fixture.artist.name}</h1>
      <SidebarLinkInput
        categoryFilter='social'
        existingPlatforms={[]}
        onAdd={() => {}}
        onCancel={() => setPreview(true)}
        onSaveLink={async ({ normalizedUrl, suggestedTitle }) => {
          const site = fixture.checkedSite(
            normalizedUrl,
            suggestedTitle,
            BASE_URL
          );
          if (!site) {
            throw new FetchError('Refused', 422, undefined, {
              error: 'This address is not safe to open.',
            });
          }
          setLinks(current => [...current, site]);
        }}
      />
    </div>
  );
}

const meta = {
  title: 'Profile/ArtistWebsites',
  component: ArtistWebsites,
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
} satisfies Meta<typeof ArtistWebsites>;
export default meta;

type Story = StoryObj<typeof meta>;
export const WebsiteReview: Story = {};

const checkLinks: Story['play'] = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByLabelText('Add Link'));
  await userEvent.paste(fixture.websitePaste);
  for (const [index, title] of fixture.websiteNames) {
    const input = await canvas.findByLabelText(`Link name ${index}`);
    await userEvent.clear(input);
    await userEvent.type(input, title);
  }
  await userEvent.click(canvas.getByRole('button', { name: 'Add to page' }));
  await canvas.findByText('This address is not safe to open.');
  await canvas.findByRole('button', { name: 'Done' });
};
export const Checked: Story = { play: checkLinks };
export const Published: Story = {
  play: async context => {
    await checkLinks(context);
    const { canvas, userEvent } = context;
    await userEvent.click(canvas.getByRole('button', { name: 'Done' }));
    await canvas.findByRole('link', { name: 'Boutique' });
  },
};
