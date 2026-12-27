import { ATTACHMENT_ONLY_MESSAGE_TEXT } from '@/lib/ai/gateway-errors';
import { isChatUploadUrl } from '@/lib/chat/attachment-policy';
import { CHAT_COMPOSER_MAX_WIDTH } from './chat-layout';
import type { FileUIPart, MessagePart } from './types';

interface Preview {
  width: number;
  height: number;
  poster?: string;
}

// Decode the local file alongside the upload. Never send the poster to the model.
export function filmPreview(file: File, signal: AbortSignal) {
  return new Promise<Preview | undefined>(resolve => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      video.onloadeddata = video.onerror = null;
      URL.revokeObjectURL(url);
      const { videoWidth: width, videoHeight: height } = video;
      if (!width || !height) return resolve(undefined);
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 480 / Math.max(width, height));
        canvas.width = width * scale;
        canvas.height = height * scale;
        canvas
          .getContext('2d')
          ?.drawImage(video, 0, 0, canvas.width, canvas.height);
        resolve({
          width,
          height,
          poster: canvas.toDataURL('image/jpeg', 0.75),
        });
      } catch {
        resolve({ width, height });
      }
    };
    const timer = setTimeout(done, 3000);
    signal.addEventListener('abort', done, { once: true });
    video.onloadeddata = video.onerror = done;
    video.muted = video.playsInline = true;
    video.src = url;
  });
}

const previews = new Map<string, Preview>();
export function rememberPreview(url: string, preview?: Preview) {
  if (!preview) return;
  previews.set(url, preview);
  try {
    sessionStorage.setItem('film:' + url, JSON.stringify(preview));
    previews.delete(url);
  } catch {
    if (previews.size > 40) previews.delete(previews.keys().next().value ?? '');
  }
}

export function readPreview(url: string): Preview {
  try {
    const stored = sessionStorage.getItem('film:' + url);
    if (stored) return JSON.parse(stored);
  } catch {
    /* Storage may be disabled. */
  }
  return previews.get(url) ?? { width: 16, height: 9 };
}

export function isFilm(file: { mediaType?: string; url: string }) {
  return file.mediaType?.startsWith('video/') && isChatUploadUrl(file.url);
}

// The history API returns clientMessageId and text only. Keep references in
// this tab, keyed to that exact user turn, never to matching text or position.
export function rememberFilms(id: string, files?: readonly FileUIPart[]) {
  const films = files?.filter(isFilm);
  if (!films?.length) return;
  try {
    sessionStorage.setItem('films:' + id, JSON.stringify(films));
  } catch {
    /* Sending must work without storage. */
  }
}

export function restoredFilms(id?: string | null): FileUIPart[] {
  if (!id) return [];
  try {
    const files: FileUIPart[] = JSON.parse(
      sessionStorage.getItem('films:' + id) ?? '[]'
    );
    return files.filter(file => file.type === 'file' && isFilm(file));
  } catch {
    return [];
  }
}

export function filmMessageText(content: string, films: readonly FileUIPart[]) {
  return films.length && content === ATTACHMENT_ONLY_MESSAGE_TEXT
    ? ''
    : content;
}

// Keep the column stable even while virtualization unmounts the film.
export function filmColumnStyle(
  messages: readonly { role: string; parts: readonly MessagePart[] }[]
) {
  return messages.some(
    message =>
      message.role === 'user' &&
      message.parts.some(part => part.type === 'file' && isFilm(part))
  )
    ? { maxWidth: CHAT_COMPOSER_MAX_WIDTH, overflow: 'visible' }
    : undefined;
}
