import { Button } from '@jovie/ui';
import Link from 'next/link';
import { PUBLIC_ENTRY_HREF } from '@/constants/routes';
import {
  DEMO_CAPTIONS_PUBLIC_PATH,
  getDemoVideoDownloadHref,
  getDemoVideoPosterUrl,
  getDemoVideoUrl,
} from '@/lib/demo-video';
import { DemoVideoPlayer } from './DemoVideoPlayer';

/**
 * The demo video page body. No public route mounts it until the video is
 * approved (JOV-7208); a route that ships it renders it unconditionally.
 */
export function DemoVideoPage() {
  const videoUrl = getDemoVideoUrl();
  const posterUrl = getDemoVideoPosterUrl();
  const downloadHref = getDemoVideoDownloadHref(videoUrl);

  return (
    <section
      className='mx-auto flex w-full max-w-5xl flex-col items-center px-4 py-16 sm:px-6 lg:py-24'
      data-testid='demo-video-page'
    >
      <h1 className='max-w-3xl text-center text-4xl font-bold leading-tight text-primary-token sm:text-5xl'>
        Jovie Turns Artist Signals Into Execution
      </h1>

      <div className='mt-10 w-full sm:mt-14'>
        <DemoVideoPlayer
          captionsUrl={DEMO_CAPTIONS_PUBLIC_PATH}
          controls
          label='Jovie Demo Video'
          posterUrl={posterUrl}
          videoUrl={videoUrl}
        />
      </div>

      <div className='mt-10 flex flex-wrap items-center justify-center gap-4'>
        <a
          href={downloadHref}
          className='inline-flex h-12 items-center rounded-full border border-subtle px-8 text-sm font-semibold text-primary-token transition-colors motion-reduce:!transition-none hover:bg-(--color-cell-hover)'
          download='jovie-demo.mp4'
        >
          Download demo
        </a>
        <Button
          asChild
          variant='primary'
          className='h-12 px-8 text-sm font-semibold'
        >
          <Link href={PUBLIC_ENTRY_HREF}>Try it free</Link>
        </Button>
      </div>
    </section>
  );
}
