import { PublicTableOfContents } from '@/components/molecules/PublicTableOfContents';
import type { TocEntry } from '@/types/docs';

export interface BlogTableOfContentsProps {
  readonly toc: TocEntry[];
}

export function BlogTableOfContents({ toc }: BlogTableOfContentsProps) {
  return (
    <PublicTableOfContents
      toc={toc}
      stickyClassName='max-xl:hidden xl:sticky xl:top-24 xl:self-start'
      trackActiveHeading
    />
  );
}
