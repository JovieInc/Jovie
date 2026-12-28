'use client';

import { Button, Input } from '@jovie/ui';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CopyableUrlRow } from '@/components/molecules/CopyableUrlRow';
import { DatePicker } from '@/components/molecules/DatePicker';
import {
  DrawerFormField,
  EntitySidebarShell,
} from '@/components/molecules/drawer';
import { BASE_URL } from '@/constants/domains';
import { RELEASE_CTAS } from '@/lib/creator/segment-registry';
import { releaseInstant } from '@/lib/discography/release-time';
import { publishSong } from '@/lib/domain/publish-song';
import { createRelease } from '../dashboard/releases/actions';

export function NewSongDrawer({ onClose }: { readonly onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [cover, setCover] = useState<File>();
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!cover) return;
    const url = URL.createObjectURL(cover);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);
  const [draft, setDraft] = useState<{ id: string; profileId: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [path, setPath] = useState('');
  async function submit() {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!title.trim()) return setError('Add a name.');
    if (!cover) return setError('Add a cover.');
    if (!date || releaseInstant(date, zone).getTime() <= Date.now())
      return setError('Choose a future date.');
    setBusy(true);
    setError('');
    try {
      let song = draft;
      if (!song) {
        const result = await createRelease({
          title: title.trim(),
          releaseType: 'single',
        });
        if (!result.success || !result.release) return setError(result.message);
        song = { id: result.release.id, profileId: result.release.profileId };
        setDraft(song);
      }
      const body = new FormData();
      body.append('file', cover);
      const response = await fetch(
        `/api/images/artwork/upload?releaseId=${encodeURIComponent(song.id)}`,
        { method: 'POST', body }
      );
      if (!response.ok) return setError('The cover didn’t upload. Try again.');
      setPath(await publishSong({ ...song, date, zone }));
      router.refresh();
    } catch {
      setError(
        'Couldn’t make this link. Check that your profile is public and try again.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <EntitySidebarShell
      isOpen
      title={RELEASE_CTAS.newSong.text}
      ariaLabel={RELEASE_CTAS.newSong.text}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        !path && (
          <Button className='w-full' disabled={busy} onClick={submit}>
            {busy ? 'Making link…' : 'Make Link'}
          </Button>
        )
      }
    >
      {preview && cover && (
        <Image
          src={preview}
          alt='Selected cover'
          width={320}
          height={320}
          unoptimized
          className='mx-auto mb-4 aspect-square w-full max-w-xs rounded-xl object-contain'
        />
      )}
      {path ? (
        <div className='flex flex-col gap-3'>
          <a className='text-primary-token font-medium' href={path}>
            {title}
          </a>
          <CopyableUrlRow url={new URL(path, BASE_URL).href} showOpen={false} />
        </div>
      ) : (
        <div className='flex flex-col gap-4'>
          <DrawerFormField
            label={RELEASE_CTAS.songName.text}
            htmlFor='song-name'
          >
            <Input
              id='song-name'
              disabled={busy || !!draft}
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
          </DrawerFormField>
          <DrawerFormField label='Cover' htmlFor='song-cover'>
            <Input
              type='file'
              accept='image/jpeg,image/png,image/webp'
              id='song-cover'
              disabled={busy}
              onChange={e => setCover(e.target.files?.[0])}
            />
          </DrawerFormField>
          <DrawerFormField label='Comes Out' htmlFor='song-date'>
            <DatePicker
              id='song-date'
              disablePortal
              disabled={busy}
              value={date}
              onChange={setDate}
            />
          </DrawerFormField>
          {error && (
            <p role='alert' className='text-sm text-primary-token'>
              {error}
            </p>
          )}
        </div>
      )}
    </EntitySidebarShell>
  );
}
