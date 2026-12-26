import { NextResponse } from 'next/server';
import {
  artistPath,
  keepEmails,
  type MessageArtist,
  type MessageProps,
} from './message';
import { renderStandalonePage } from './standalone-page';

export const home = { label: 'Go to Jovie', href: '/' };
export const updates = {
  label: 'Go to What’s New',
  href: '/changelog#changelog-subscribe',
};

export function page(props: MessageProps, status = 200) {
  return new NextResponse(renderStandalonePage(props), {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export function openPage(artist?: MessageArtist) {
  return artist ? { label: 'Open Page', href: artistPath(artist) } : home;
}

export function oldLink(
  status = 400,
  artist?: MessageArtist,
  primary = openPage(artist),
  message = 'Sign up again for a new one'
) {
  return page({ title: 'This link is old', message, primary, artist }, status);
}

export function retry(status = 500, submit = true) {
  return page(
    {
      title: 'Back in a moment',
      message: 'It’s on our side, not yours',
      primary: submit
        ? { label: 'Try Again', submit: true }
        : { label: 'Try Again', href: '' },
    },
    status
  );
}

export function ask(
  message: string,
  artist?: MessageArtist,
  href = openPage(artist).href
) {
  return page({
    title: 'Stop these emails?',
    message,
    primary: { label: 'Unsubscribe', submit: true },
    secondary: { label: keepEmails, href },
    artist,
  });
}

export function done(
  message: string,
  artist?: MessageArtist,
  primary = openPage(artist)
) {
  return page({ title: 'You’re unsubscribed', message, primary, artist });
}
