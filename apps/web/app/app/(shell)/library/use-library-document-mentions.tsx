'use client';

import { Button } from '@jovie/ui';
import { useMemo, useState } from 'react';
import { DSP_LOGO_CONFIG, DspLogo } from '@/components/atoms/DspLogo';
import { DrawerBackButton } from '@/components/molecules/drawer/DrawerBackButton';
import { EntitySidebarShell } from '@/components/molecules/drawer/EntitySidebarShell';
import { ReleaseSidebar } from '@/components/organisms/release-sidebar/ReleaseSidebar';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import { DSP_CONFIGS } from '@/lib/dsp-registry';
import { useReleasesQuery } from '@/lib/queries/useReleasesQuery';
import type { MentionAttributes } from '@/lib/rich-text/document';

const DSP_MENTIONS: readonly MentionAttributes[] = Object.keys(
  DSP_LOGO_CONFIG
).flatMap(id => {
  const label = DSP_CONFIGS[id]?.name;
  return label ? [{ kind: 'dsp', id, label }] : [];
});

export function useLibraryDocumentMentions(
  creatorProfileId: string,
  documentTitle: string
) {
  const { data: releases } = useReleasesQuery(creatorProfileId);
  const [openMention, setOpenMention] = useState<MentionAttributes | null>(
    null
  );
  const mentions = useMemo(
    () => ({
      entities: [
        ...(releases ?? []).map(release => ({
          kind: 'release' as const,
          id: release.id,
          label: release.title,
        })),
        ...DSP_MENTIONS,
      ],
      onOpen: setOpenMention,
    }),
    [releases]
  );

  const mentionedRelease =
    openMention?.kind === 'release'
      ? releases?.find(release => release.id === openMention.id)
      : undefined;

  if (mentionedRelease) {
    return {
      mentions,
      panel: (
        <ReleaseSidebar
          release={mentionedRelease}
          mode='view'
          isOpen
          providerConfig={PROVIDER_CONFIG}
          onClose={() => setOpenMention(null)}
          readOnly
        />
      ),
    };
  }

  if (openMention?.kind === 'dsp') {
    return {
      mentions,
      panel: (
        <EntitySidebarShell
          isOpen
          ariaLabel={openMention.label}
          title={openMention.label}
          onClose={() => setOpenMention(null)}
        >
          <div className='flex flex-col gap-3 p-3'>
            <DrawerBackButton
              label={documentTitle}
              onClick={() => setOpenMention(null)}
            />
            <DspLogo provider={openMention.id as ProviderKey} height={24} />
            {(releases ?? [])
              .filter(release =>
                release.providers.some(
                  provider => provider.key === openMention.id
                )
              )
              .map(release => (
                <Button
                  key={release.id}
                  variant='ghost'
                  className='justify-start'
                  onClick={() =>
                    setOpenMention({
                      kind: 'release',
                      id: release.id,
                      label: release.title,
                    })
                  }
                >
                  {release.title}
                </Button>
              ))}
          </div>
        </EntitySidebarShell>
      ),
    };
  }

  return { mentions, panel: null };
}
