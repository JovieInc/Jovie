import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { BASE_URL } from '@/constants/domains';
import { SidebarLinkInput } from '@/features/dashboard/organisms/profile-contact-sidebar/SidebarLinkInput';
import { ProfileCompactTemplate } from '@/features/profile/templates/ProfileCompactTemplate';
import { FetchError } from '@/lib/queries/fetch';
import type { LegacySocialLink } from '@/types/db';

function ArtistWebsites() {
  const [links, setLinks] = useState<LegacySocialLink[]>([]);
  const [preview, setPreview] = useState(false);
  const artist = {
    id: 'page-2',
    owner_user_id: 'owner-2',
    handle: 'luneauxpins',
    name: 'Lune aux Pins',
    location: 'Montréal',
    spotify_id: '',
    is_verified: false,
    is_featured: false,
    published: true,
    marketing_opt_out: true,
    created_at: '2026-12-20T00:00:00Z',
  };
  if (preview) {
    return (
      <ProfileCompactTemplate
        mode='profile'
        artist={artist}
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
      <h1 className='text-lg font-semibold'>{artist.name}</h1>
      <SidebarLinkInput
        categoryFilter='social'
        existingPlatforms={[]}
        onAdd={() => {}}
        onCancel={() => setPreview(true)}
        onSaveLink={async link => {
          const host = new URL(link.normalizedUrl).hostname;
          if (!['shop.example', 'tickets.example'].includes(host)) {
            throw new FetchError('Refused', 422, undefined, {
              error: 'This address is not safe to open.',
            });
          }
          const id =
            host === 'shop.example'
              ? 'w_abcdefghijklmnop'
              : 'w_qrstuvwxyz012345';
          setLinks(current => [
            ...current,
            {
              id,
              artist_id: artist.id,
              displayText: link.suggestedTitle,
              platform: 'website',
              url: `${BASE_URL}/out/${id}`,
              clicks: 0,
              created_at: artist.created_at,
            },
          ]);
        }}
      />
    </div>
  );
}

const meta = {
  title: 'Profile/ArtistWebsites',
  component: ArtistWebsites,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ArtistWebsites>;
export default meta;

export const WebsiteReview: StoryObj<typeof meta> = {};
