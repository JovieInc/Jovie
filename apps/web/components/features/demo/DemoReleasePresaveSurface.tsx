'use client';

import { PlainButton } from '@jovie/ui';
import { Share2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DspServiceIcon } from '@/components/atoms/DspLogo';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';
import {
  ActionDial,
  type ActionDialOption,
} from '@/features/release/ActionDial';
import { SmartLinkPoweredByFooter } from '@/features/release/SmartLinkPagePrimitives';
import {
  SMART_LINK_HERO_ARTIST_CLASS,
  SMART_LINK_HERO_TITLE_CLASS,
  SMART_LINK_MENU_ICON_CLASS,
  SMART_LINK_MENU_ITEM_CLASS,
  SmartLinkShell,
} from '@/features/release/SmartLinkShell';
import { PublicShareActionList } from '@/features/share/PublicShareMenu';
import { buildReleaseShareContext } from '@/lib/share/context';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { DemoClientProviders } from './DemoClientProviders';

const THE_DEEP_END_ARTWORK = '/img/releases/the-deep-end.jpg';
const THE_DEEP_END_ARTIST = 'Cosmic Gate & Tim White';
const THE_DEEP_END_LISTEN_URL = 'https://cosmicgate.choons.at/thedeepend';
const THE_DEEP_END_PROVIDERS = [
  {
    id: 'apple_music',
    label: 'Apple Music',
    icon: <DspServiceIcon provider='apple_music' />,
    href: 'https://music.apple.com/ie/album/the-deep-end-single/1207348536',
  },
  {
    id: 'soundcloud',
    label: 'SoundCloud',
    icon: <DspServiceIcon provider='soundcloud' />,
    href: 'https://soundcloud.com/blackholerecordings/cosmic-gate-tim-white-the-deep-end-asot799',
  },
] as const satisfies readonly ActionDialOption[];

/**
 * Demo surface for the live Deep End smart link state.
 * Uses verified release credit and real artwork so marketing screenshots never
 * show empty placeholders or misattribute the record.
 */
export function DemoReleasePresaveSurface() {
  const [selectedId, setSelectedId] = useState<string>(
    THE_DEEP_END_PROVIDERS[0].id
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const shareContext = buildReleaseShareContext({
    username: TIM_WHITE_PROFILE.handle,
    slug: 'the-deep-end',
    title: 'The Deep End',
    artistName: THE_DEEP_END_ARTIST,
    artworkUrl: THE_DEEP_END_ARTWORK,
  });
  return (
    <DemoClientProviders>
      <div data-testid='demo-showcase-release-presave'>
        <SmartLinkShell
          artworkUrl={THE_DEEP_END_ARTWORK}
          artworkAlt='The Deep End artwork'
          onMenuOpen={() => setMenuOpen(true)}
          showBrandMark={false}
          heroMeta={
            <div>
              <p className='mb-2 inline-flex rounded-full border border-on-media/10 px-2.5 py-1 text-2xs font-[520] tracking-[0.08em] text-muted-foreground'>
                Out now
              </p>
              <h1 className={SMART_LINK_HERO_TITLE_CLASS}>The Deep End</h1>
              <Link
                href={`/${TIM_WHITE_PROFILE.handle}`}
                className={SMART_LINK_HERO_ARTIST_CLASS}
              >
                {THE_DEEP_END_ARTIST}
              </Link>
            </div>
          }
        >
          <div className='relative z-10 flex min-h-0 flex-1 flex-col px-5 pt-4'>
            <div className='flex flex-col items-center'>
              <ActionDial
                layout='picker'
                options={THE_DEEP_END_PROVIDERS}
                selectedId={selectedId}
                onSelect={setSelectedId}
                actionLabel='Stream Now'
                groupLabel='Choose a streaming service'
              />
              <a
                href={THE_DEEP_END_LISTEN_URL}
                target='_blank'
                rel='noopener noreferrer'
                className='focus-ring-themed inline-flex min-h-11 items-center rounded-full px-3 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground'
              >
                Listen Everywhere
              </a>
            </div>

            <div className='mt-auto'>
              <SmartLinkPoweredByFooter />
            </div>
          </div>
        </SmartLinkShell>
        <ProfileDrawerShell
          open={menuOpen}
          onOpenChange={setMenuOpen}
          title='Menu'
        >
          <div className='flex flex-col gap-0.5'>
            <PlainButton
              className={SMART_LINK_MENU_ITEM_CLASS}
              onClick={() => {
                setMenuOpen(false);
                setShareOpen(true);
              }}
            >
              <Share2 className={SMART_LINK_MENU_ICON_CLASS} />
              Share
            </PlainButton>
          </div>
        </ProfileDrawerShell>
        <ProfileDrawerShell
          open={shareOpen}
          onOpenChange={setShareOpen}
          title='Share'
          subtitle='Share this release'
        >
          <PublicShareActionList
            context={shareContext}
            onActionComplete={() => setShareOpen(false)}
          />
        </ProfileDrawerShell>
      </div>
    </DemoClientProviders>
  );
}
