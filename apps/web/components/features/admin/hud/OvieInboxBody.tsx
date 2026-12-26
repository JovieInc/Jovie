'use client';
// @coverage-via apps/web/components/features/admin/hud/OvieInbox.markdown.test.tsx

import type { Components } from 'streamdown';
import { ChatMarkdown } from '@/components/jovie/components/ChatMarkdown';
import { OvieInboxMarkdownImage } from './OvieInboxMarkdownImage';

const OVIE_INBOX_MARKDOWN_COMPONENTS: Components = {
  img: ({ src, alt }) => <OvieInboxMarkdownImage src={src} alt={alt} />,
};

const OVIE_INBOX_DOCUMENT_COMPONENTS: Components = {
  img: ({ src, alt }) => (
    <OvieInboxMarkdownImage src={src} alt={alt} size='document' />
  ),
};

export function OvieInboxBody({
  body,
  variant = 'card',
}: {
  readonly body: string;
  readonly variant?: 'card' | 'document';
}) {
  return (
    <div
      className='mt-2 text-app text-secondary-token'
      data-testid='ovie-inbox-body'
    >
      <ChatMarkdown
        content={body}
        className='text-secondary-token'
        components={
          variant === 'document'
            ? OVIE_INBOX_DOCUMENT_COMPONENTS
            : OVIE_INBOX_MARKDOWN_COMPONENTS
        }
      />
    </div>
  );
}
