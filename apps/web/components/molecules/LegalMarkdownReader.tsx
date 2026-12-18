import { cn } from '@/lib/utils';

export interface LegalMarkdownReaderProps {
  readonly html: string;
  readonly className?: string;
}

const LEGAL_MARKDOWN_STYLES = cn(
  'max-w-none min-w-0 text-mid leading-7 text-primary-token',
  '[&_h1]:scroll-mt-24 [&_h1]:mb-4 [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:text-primary-token',
  '[&_h2]:scroll-mt-24 [&_h2]:mt-12 [&_h2]:mb-4 [&_h2]:border-b [&_h2]:border-subtle [&_h2]:pb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-primary-token',
  '[&_h3]:scroll-mt-24 [&_h3]:mt-8 [&_h3]:mb-3 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-primary-token',
  '[&_h4]:scroll-mt-24 [&_h4]:mt-7 [&_h4]:mb-2 [&_h4]:text-mid [&_h4]:font-semibold [&_h4]:text-primary-token',
  '[&_p]:mb-5 [&_p]:text-mid [&_p]:leading-7 [&_p]:text-secondary-token',
  '[&_a]:break-words [&_a]:font-medium [&_a]:text-primary-token [&_a]:underline [&_a]:decoration-border-default [&_a]:underline-offset-4 hover:[&_a]:decoration-primary-token',
  '[&_strong]:font-medium [&_strong]:text-primary-token',
  '[&_em]:text-primary-token',
  '[&_del]:text-tertiary-token',
  '[&_blockquote]:my-7 [&_blockquote]:border-l [&_blockquote]:border-default [&_blockquote]:pl-4',
  '[&_blockquote_p]:mb-3 [&_blockquote_p]:text-secondary-token',
  '[&_blockquote_p:last-child]:mb-0',
  '[&_ul]:my-5 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5',
  '[&_ol]:my-5 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5',
  '[&_li]:pl-1 [&_li]:text-mid [&_li]:leading-7 [&_li]:text-secondary-token',
  '[&_li::marker]:text-tertiary-token',
  '[&_ul.contains-task-list]:list-none [&_ul.contains-task-list]:pl-0',
  '[&_li.task-list-item]:flex [&_li.task-list-item]:items-start [&_li.task-list-item]:gap-2 [&_li.task-list-item]:pl-0',
  '[&_li.task-list-item_input]:mt-[0.45rem] [&_li.task-list-item_input]:h-3.5 [&_li.task-list-item_input]:w-3.5 [&_li.task-list-item_input]:shrink-0 [&_li.task-list-item_input]:accent-(--color-accent)',
  '[&_code]:rounded-md [&_code]:bg-surface-2 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.92em] [&_code]:text-primary-token',
  '[&_pre]:my-7 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-subtle [&_pre]:bg-surface-1 [&_pre]:p-4 [&_pre]:focus-visible:outline-2 [&_pre]:focus-visible:outline-offset-2 [&_pre]:focus-visible:outline-focus',
  '[&_pre_code]:block [&_pre_code]:min-w-max [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-app [&_pre_code]:leading-6 [&_pre_code]:text-secondary-token',
  '[&_table]:my-7 [&_table]:block [&_table]:w-full [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-separate [&_table]:border-spacing-0 [&_table]:text-left [&_table]:text-sm [&_table]:focus-visible:outline-2 [&_table]:focus-visible:outline-offset-2 [&_table]:focus-visible:outline-focus',
  '[&_th]:min-w-[12rem] [&_th]:border-b [&_th]:border-default [&_th]:bg-surface-1 [&_th]:px-3 [&_th]:py-2 [&_th]:font-medium [&_th]:text-primary-token',
  '[&_td]:min-w-[12rem] [&_td]:border-b [&_td]:border-subtle [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-top [&_td]:text-secondary-token',
  '[&_tr:last-child_td]:border-b-0',
  '[&_hr]:my-10 [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-subtle'
);
/**
 * Wide legal tables and code blocks scroll horizontally. Axe requires that
 * scroll container to be keyboard-reachable. Existing tabindex values stay.
 */
export function focusLegalScrollRegions(html: string): string {
  return html.replace(
    /<(table|pre)\b([^>]*?)>/gi,
    (match, tag: string, attrs: string) => {
      if (/\btabindex\s*=/i.test(` ${attrs}`)) return match;
      return `<${tag}${attrs} tabindex="0">`;
    }
  );
}

export function LegalMarkdownReader({
  html,
  className,
}: LegalMarkdownReaderProps) {
  // HTML is sanitized server-side in createMarkdownDocument() — see
  // apps/web/lib/docs/getMarkdownDocument.ts.
  return (
    <article className={cn('relative', className)}>
      <div
        className={LEGAL_MARKDOWN_STYLES}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: HTML sanitized server-side in createMarkdownDocument
        dangerouslySetInnerHTML={{ __html: focusLegalScrollRegions(html) }}
      />
    </article>
  );
}
