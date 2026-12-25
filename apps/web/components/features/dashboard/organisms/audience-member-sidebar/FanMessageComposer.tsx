'use client';

import { Button, Textarea } from '@jovie/ui';
import { useState } from 'react';
import { toast } from '@/components/feedback';
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogTitle,
} from '@/components/organisms/Dialog';
import { copyToClipboard } from '@/hooks/useClipboard';
import { track } from '@/lib/analytics';
import { redactUnsharedContact } from '@/lib/audience/share-gate';
import { buildFanMessageLinks } from '@/lib/deep-links';
import type { AudienceMember } from '@/types';

// The menu opens the existing details panel with a fresh request. Keep
// the editable text solely in the mounted dialog, never on the row.
export const messageRequest = Symbol('messageRequest');
export type MessageMember = AudienceMember & { [messageRequest]?: string };

export function FanMessageComposer({
  member: rawMember,
  onClose,
}: {
  readonly member: AudienceMember;
  readonly onClose: () => void;
}) {
  const member = redactUnsharedContact(rawMember);
  const [draft, setDraft] = useState(
    'Hey, thanks for following along! How did you find me?'
  );
  const links = buildFanMessageLinks(member, draft, navigator.userAgent);
  const disabled = !draft.trim();
  async function copy() {
    if (await copyToClipboard(draft)) toast.success('Message copied');
    else toast.error('Select the message and copy it manually.');
  }
  return (
    <Dialog open onClose={onClose} size='sm'>
      <DialogTitle>
        Message {member.displayName || member.email || member.phone}
      </DialogTitle>
      <DialogDescription>
        Review your message in your app and press send there.
      </DialogDescription>
      <DialogBody className='space-y-3'>
        <Textarea
          aria-label='Message'
          rows={4}
          maxLength={500}
          value={draft}
          onChange={event => setDraft(event.target.value)}
        />
        <div className='flex flex-wrap gap-2'>
          {Object.entries(links).map(([app, href]) => (
            <Button
              key={app}
              variant='secondary'
              disabled={disabled}
              onClick={() => {
                if (app === 'WhatsApp')
                  window.open(href, '_blank', 'noopener,noreferrer');
                else window.location.assign(href);
                track('audience_message_opened', {
                  app,
                  action: `opened a message in ${app}`,
                });
              }}
            >
              {app}
            </Button>
          ))}
          <Button variant='ghost' disabled={disabled} onClick={copy}>
            Copy Message
          </Button>
        </div>
      </DialogBody>
    </Dialog>
  );
}
