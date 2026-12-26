import { escapeHtml as escape } from '@/lib/email/utils';
import {
  artistPath,
  imageSource,
  localPath,
  type MessageArtist,
  type MessageProps,
  messageStylesheet,
} from './message';

function preview(artist: MessageArtist) {
  const photo = imageSource(artist.avatar);
  const name = escape(artist.name);
  const { release } = artist;
  const cover = imageSource(release?.artwork ?? null);
  const record =
    release && cover
      ? `<span class="message-record"><img src="${escape(cover)}" alt=""><span>${escape(release.title)}<small>${escape(release.details)}</small></span></span>`
      : '';
  return `<a class="message-rise" href="${artistPath(artist)}" aria-label="Open Page for ${name}">
  <span class="message-artist">
    ${photo ? `<img class="message-blur" src="${escape(photo)}" alt="">` : ''}
    <span class="message-profile">
      ${photo ? `<img class="message-avatar" src="${escape(photo)}" alt="">` : `<span class="message-avatar">${escape(Array.from(artist.name)[0] ?? '')}</span>`}
      <span class="message-name">${name}</span><small>jov.ie/${escape(artist.handle)}</small>
      <span class="message-tools"></span>${record}
    </span>
  </span></a>`;
}

export function renderStandalonePage({
  title,
  message,
  primary,
  secondary,
  artist,
}: MessageProps) {
  // No action attribute: submit to the original signed URL without reflecting
  // a bearer token in the document, including for already-delivered emails.
  let action = '';
  if (primary) {
    const label = `<span>${escape(primary.label)}</span>`;
    action =
      'submit' in primary
        ? `<form method="post"><button type="submit">${label}</button></form>`
        : `<a href="${escape(localPath(primary.href))}">${label}</a>`;
  }
  const quiet = secondary
    ? `<a href="${escape(localPath(secondary.href))}">${escape(secondary.label)}</a>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${escape(title)}</title>
<link rel="stylesheet" href="${messageStylesheet}"></head>
<body class="message-document"><main class="jovie-message"><h1>${escape(title)}</h1><p>${escape(message)}</p>
<div class="message-actions">${action}${quiet}</div>${artist ? preview(artist) : ''}</main></body></html>`;
}
