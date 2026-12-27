/**
 * Promo Download Thank-You Email Template
 *
 * Sent after OTP verification succeeds. Contains download links
 * for all active files in the release's promo gate.
 */

import { APP_NAME } from '@/constants/app';
import { BASE_URL } from '@/constants/domains';
import {
  emailCover,
  emailDetails,
  emailFooterLine,
  emailHeading,
  emailLink,
  emailParagraph,
  renderEmailLayout,
} from '../layout';
import { escapeHtml } from '../utils';

export interface PromoDownloadFile {
  title: string;
  downloadUrl: string;
  fileMimeType: string;
  fileSizeBytes: number | null;
}

export interface PromoDownloadThankYouTemplateData {
  /** Release title */
  releaseTitle: string;
  /** Artist display name */
  artistName: string;
  /** Artist username/handle */
  artistHandle: string;
  /** Release artwork URL (optional) */
  artworkUrl?: string | null;
  /** Download files with signed URLs */
  files: PromoDownloadFile[];
}

function formatFileSize(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatExtension(mimeType: string): string {
  const map: Record<string, string> = {
    'audio/mpeg': 'MP3',
    'audio/wav': 'WAV',
    'audio/flac': 'FLAC',
    'audio/aiff': 'AIFF',
    'audio/mp4': 'M4A',
    'audio/x-m4a': 'M4A',
  };
  return map[mimeType] ?? 'Audio';
}

export function getPromoDownloadThankYouSubject(
  data: PromoDownloadThankYouTemplateData
): string {
  return `Your download from ${data.artistName} is ready`;
}

export function getPromoDownloadThankYouText(
  data: PromoDownloadThankYouTemplateData
): string {
  const fileList = data.files
    .map(f => {
      const size = formatFileSize(f.fileSizeBytes);
      const ext = formatExtension(f.fileMimeType);
      const sizeInfo = size ? `, ${size}` : '';
      return `- ${f.title} (${ext}${sizeInfo}): ${f.downloadUrl}`;
    })
    .join('\n');

  const profileUrl = `${BASE_URL}/${data.artistHandle}`;
  const prefsUrl = `${profileUrl}/notifications`;

  return `Your download from ${data.artistName} is ready.

${fileList}

These links expire in 1 hour. After that, visit the release page to re-verify.

You've been added to ${data.artistName}'s promo list.
Manage preferences: ${prefsUrl}

${APP_NAME}`;
}

export function getPromoDownloadThankYouHtml(
  data: PromoDownloadThankYouTemplateData
): string {
  const safeArtist = escapeHtml(data.artistName);
  const profileUrl = `${BASE_URL}/${data.artistHandle}`;
  const prefsUrl = `${profileUrl}/notifications`;

  const fileRows = data.files.map(f => {
    const size = formatFileSize(f.fileSizeBytes);
    const ext = formatExtension(f.fileMimeType);
    return {
      label: f.title,
      valueHtml: `${emailLink(f.downloadUrl, 'Download')} &middot; ${ext}${size ? ` / ${size}` : ''}`,
    };
  });

  return renderEmailLayout({
    title: getPromoDownloadThankYouSubject(data),
    sender: { kind: 'artist', name: data.artistName },
    bodyHtml: [
      data.artworkUrl ? emailCover(data.artworkUrl, data.releaseTitle) : '',
      emailHeading(data.releaseTitle),
      emailParagraph(`by ${safeArtist}`, { tone: 'secondary' }),
      emailDetails(fileRows),
      emailParagraph(
        'These links expire in 1 hour. After that, visit the release page to re-verify.',
        { tone: 'secondary', size: 'small' }
      ),
    ].join(''),
    footerHtml: [
      emailFooterLine(
        `You've been added to ${safeArtist}'s promo list. ${emailLink(prefsUrl, 'Manage preferences')}`
      ),
    ],
  });
}
