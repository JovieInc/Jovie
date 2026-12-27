'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useOptionalDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import {
  CardFailureBar,
  useAskBoxCardFailure,
} from '@/components/organisms/CardFailureProvider';
import { PageComposerHost } from '@/components/organisms/o-presence/PageComposerHost';
import { APP_ROUTES } from '@/constants/routes';
import { ApprovalSlot } from './approval/ApprovalSlot';
import { ChatInput } from './components/ChatInput';
import { stageHomeFiles } from './home-attachments';

export function HomeComposer() {
  const router = useRouter();
  const cardFailed = useAskBoxCardFailure();
  const profileId = useOptionalDashboardData()?.selectedProfile?.id;
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <PageComposerHost>
      <ApprovalSlot busy={!!message.trim()}>
        {cardFailed ? (
          <CardFailureBar />
        ) : (
          <ChatInput
            value={message}
            onChange={setMessage}
            variant='hero'
            placeholder='Ask Jovie anything'
            isLoading={false}
            isSubmitting={false}
            onFileAttach={
              profileId ? () => fileInput.current?.click() : undefined
            }
            onSubmit={event => {
              event?.preventDefault();
              const text = message.trim();
              if (text)
                router.push(`${APP_ROUTES.CHAT}?q=${encodeURIComponent(text)}`);
            }}
          />
        )}
      </ApprovalSlot>
      <input
        hidden
        type='file'
        ref={fileInput}
        multiple
        onChange={event => {
          const files = event.target.files;
          if (!profileId || !files?.length) return;
          stageHomeFiles(profileId, files);
          event.target.value = '';
          router.push(APP_ROUTES.CHAT);
        }}
      />
    </PageComposerHost>
  );
}
