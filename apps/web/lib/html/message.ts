// Shared by the React layout and the script-free document returned to mail clients.
export interface MessageArtist {
  name: string;
  handle: string;
  avatar: string | null;
  release?: { title: string; details: string; artwork: string };
}

type Link = { label: string; href: string };

export interface MessageProps {
  readonly title: string;
  readonly message: string;
  readonly primary?: Link | { label: string; submit: true };
  readonly secondary?: Link;
  readonly artist?: MessageArtist;
}

export function localPath(href: string) {
  if (href === '') return href;
  return /^\/(?![\/\\])[^\s\\]*$/.test(href) ? href : '/';
}

export function artistPath(artist: MessageArtist) {
  return '/' + encodeURIComponent(artist.handle);
}

export function imageSource(url: string | null) {
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return url;
  return localPath(url) === '/' ? null : url;
}

export const messageStylesheet = '/message.css';
export const keepEmails = 'Keep Them';
