'use client';

import { useEffect, useRef } from 'react';
import { useIdleReady } from './useIdleReady';

interface ArtistNotificationsEmailFrameProps {
  readonly html: string;
  readonly label: string;
}

/**
 * Shows a sent email's own HTML, inert and cropped to its opening. A shadow
 * root keeps the page's styles off the email, and scripts in parsed markup
 * never run. It replaces a sandboxed iframe, which logs a console error
 * whenever an accessibility checker looks inside it.
 */
export function ArtistNotificationsEmailFrame({
  html,
  label,
}: Readonly<ArtistNotificationsEmailFrameProps>) {
  const ready = useIdleReady();
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!ready || !host) return;

    const email = new DOMParser().parseFromString(html, 'text/html');
    for (const script of email.querySelectorAll('script')) script.remove();
    const body = document.createElement('div');
    body.style.cssText = `all: initial; display: block; ${email.body.style.cssText}`;
    body.append(...email.body.childNodes);

    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    root.replaceChildren(body);
  }, [html, ready]);

  return (
    <div role='img' aria-label={label} className='an-email'>
      <div inert>
        <div ref={hostRef} className='an-email__frame' />
      </div>
    </div>
  );
}
