'use client';
// @coverage-via apps/web/components/features/admin/hud/OvieInbox.markdown.test.tsx

import type { Components } from 'streamdown';
import { ChatMarkdown } from '@/components/jovie/components/ChatMarkdown';
import { OvieInboxMarkdownImage } from './OvieInboxMarkdownImage';

const OVIE_INBOX_MARKDOWN_COMPONENTS: Components = {
  img: ({ src, alt }) => <OvieInboxMarkdownImage src={src} alt={alt} />,
};

export function OvieInboxBody({ body }: { readonly body: string }) {
  return (
    <div
      className='mt-2 text-app text-secondary-token'
      data-testid='ovie-inbox-body'
    >
      <ChatMarkdown
        content={body}
        className='text-secondary-token'
        components={OVIE_INBOX_MARKDOWN_COMPONENTS}
      />
    </div>
  );
}
