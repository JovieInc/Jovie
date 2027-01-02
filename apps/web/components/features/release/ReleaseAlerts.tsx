'use client';

import { Button } from '@jovie/ui';
import { Bell, Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  type ComponentType,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { track } from '@/lib/analytics';
import { hasAlertMemory } from '@/lib/notifications/alert-memory';
import {
  rememberAlertsOffered,
  reportAlertsSeen,
} from '@/lib/notifications/alerts-first';
import type { Artist } from '@/types/db';
import type { ReleaseAlertsPanelProps } from './ReleaseAlertsPanel';
import {
  hasListenedHere,
  hasSkippedToService,
  isLeavingForService,
} from './release-listen-memory';

export type ReleaseAlertsStatus = 'checking' | 'off' | 'on';

const loadPanel = () => import('./ReleaseAlertsPanel');
const warmPanel = () => void loadPanel().catch(() => undefined);

interface ReleaseAlertsProps {
  readonly artist: Artist;
  /** Release or track the fan came for; keeps song-page sign-ups countable. */
  readonly releaseId?: string;
}

/**
 * Get Alerts under the service wheel. Listen stays the page's main action:
 * this is a quiet pill, its space is reserved while the fan's state loads, and
 * nothing opens by itself.
 */
export function ReleaseAlerts({
  artist,
  releaseId,
}: Readonly<ReleaseAlertsProps>) {
  const [skippedBefore] = useState(hasSkippedToService);
  const [status, setStatus] = useState<ReleaseAlertsStatus>('checking');
  const [returned, setReturned] = useState(false);
  const [openRequest, setOpenRequest] = useState(0);
  const [Panel, setPanel] =
    useState<ComponentType<ReleaseAlertsPanelProps> | null>(null);
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const manageHref = `/${artist.handle}?mode=subscribe`;

  const showPanel = useCallback(
    () => loadPanel().then(module => setPanel(() => module.ReleaseAlertsPanel)),
    []
  );

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      setReturned(hasListenedHere());
      if (hasAlertMemory(artist.id)) showPanel().catch(() => setStatus('off'));
      else setStatus(current => (current === 'checking' ? 'off' : current));
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    // A fan on their way to a remembered service gets no extra request here.
    if (!isLeavingForService(skippedBefore)) refresh();
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [artist.id, showPanel, skippedBefore]);

  const offered = status === 'off';
  useEffect(() => {
    if (offered)
      track('release_alerts_view', {
        handle: artist.handle,
        source: 'release_page',
        release_id: releaseId,
      });
  }, [offered, artist.handle, releaseId]);

  // Offered counts once the button is really on the screen, not merely loaded.
  useEffect(() => {
    const button = trigger.current;
    if (!offered || !button) return;
    const seen = () => {
      rememberAlertsOffered(artist.id);
      reportAlertsSeen();
    };
    if (typeof IntersectionObserver === 'undefined') return seen();
    const observer = new IntersectionObserver(
      entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        seen();
      },
      { threshold: 1 }
    );
    observer.observe(button);
    return () => observer.disconnect();
  }, [offered, artist.id]);

  const handleOpen = () => {
    track('alert_cta_click', {
      flow_origin: 'subscribe',
      handle: artist.handle,
      source: 'release_page',
      release_id: releaseId,
    });
    setOpenRequest(count => count + 1);
    // Without the sheet's code the artist's own page still takes the sign-up.
    showPanel().catch(() => router.push(manageHref));
  };
  const restoreFocus = useCallback(() => {
    if (document.activeElement === document.body) trigger.current?.focus();
  }, []);

  return (
    <div
      className='flex min-h-16 flex-col items-center gap-2 text-center'
      data-testid='release-alerts'
      data-state={status}
    >
      {status === 'off' ? (
        <Button
          ref={trigger}
          type='button'
          variant='secondary'
          aria-haspopup='dialog'
          onPointerEnter={warmPanel}
          onFocus={warmPanel}
          onClick={handleOpen}
        >
          <Bell className='size-4' aria-hidden />
          Get Alerts
        </Button>
      ) : null}
      {status === 'on' ? (
        <Button asChild ref={trigger} variant='secondary'>
          <a href={manageHref}>
            <Check className='size-4' aria-hidden />
            Alerts On
          </a>
        </Button>
      ) : null}
      {returned && status === 'off' ? (
        /* design: song-alerts */
        <p className='text-pretty text-sm leading-5 text-secondary-token'>
          Join the artist’s list for new music.
        </p>
      ) : null}
      {Panel ? (
        <Panel
          artist={artist}
          releaseId={releaseId}
          openRequest={openRequest}
          onStatusChange={setStatus}
          onClosed={restoreFocus}
        />
      ) : null}
    </div>
  );
}
