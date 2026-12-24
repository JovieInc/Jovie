'use client';

import { useIdleReady } from './useIdleReady';

interface ArtistNotificationsEmailFrameProps {
  readonly html: string;
  readonly label: string;
}

/**
 * Shows a sent email's own HTML, inert, script-free and cropped to its opening.
 * Same-origin on purpose: browsers do not paint cross-origin frames until they
 * are scrolled to, which leaves the picture blank in a no-scroll capture.
 */
export function ArtistNotificationsEmailFrame({
  html,
  label,
}: Readonly<ArtistNotificationsEmailFrameProps>) {
  const ready = useIdleReady();

  return (
    <div role='img' aria-label={label} className='an-email'>
      <div inert>
        <iframe
          title={label}
          srcDoc={html}
          sandbox='allow-same-origin'
          loading={ready ? 'eager' : 'lazy'}
          className='an-email__frame'
        />
      </div>
    </div>
  );
}
