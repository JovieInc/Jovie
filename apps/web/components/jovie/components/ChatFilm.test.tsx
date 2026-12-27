import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ATTACHMENT_ONLY_MESSAGE_TEXT } from '@/lib/ai/gateway-errors';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  filmMessageText,
  filmPreview,
  readPreview,
  rememberFilms,
  rememberPreview,
  restoredFilms,
} from '../chat-films';
import { hydrateTimelineMessage } from '../message-parts';
import { ChatFilm } from './ChatFilm';

const src =
  'https://store.public.blob.vercel-storage.com/jovie/files/chat/u/film.mp4';
const props = { src, title: 'North Window', width: 1920, height: 1080 };
const play = vi.fn(async () => {});
const pause = vi.fn();
let preference = '';
const observers: ((visible: number) => void)[] = [];
const button = (name: string) => screen.getByRole('button', { name });
const see = (ratio: number, index = 0) => act(() => observers[index](ratio));

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IntersectionObserverCallback) {
        observers.push(ratio =>
          cb(
            [
              {
                isIntersecting: ratio > 0,
                boundingClientRect: { height: 100 },
                intersectionRect: { height: ratio * 100 },
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver
          )
        );
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: !!preference && query.includes(preference),
  }));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
});
afterEach(() => {
  cleanup();
  preference = '';
  sessionStorage.clear();
  observers.length = 0;
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('reserves the clamped shape, loads poster first, plays at half and pauses outside or hidden', () => {
  const image = document.createElement('img');
  vi.stubGlobal(
    'Image',
    class {
      constructor() {
        return image;
      }
    }
  );
  const { container } = render(
    <ChatFilm
      {...props}
      width={5000}
      poster='/cover.jpg'
      detail='Out January 15'
      action={{ label: 'Release', href: '/release' }}
    />
  );
  const video = container.querySelector('video')!;
  expect(Number.parseFloat(video.parentElement!.style.aspectRatio)).toBe(2.39);
  expect(video).not.toHaveAttribute('poster');
  expect(screen.getByRole('link')).toHaveAttribute('href', '/release');
  see(1);
  expect(video).toHaveAttribute('poster', '/cover.jpg');
  expect(video).not.toHaveAttribute('src');
  fireEvent.load(image);
  expect(video).toHaveAttribute('src', src);
  see(0.49, 1);
  expect(play).not.toHaveBeenCalled();
  see(0.5, 1);
  expect(play).toHaveBeenCalledOnce();
  fireEvent.playing(video);
  Object.defineProperty(video, 'duration', { value: 100 });
  fireEvent.durationChange(video);
  video.currentTime = 10;
  fireEvent.timeUpdate(video);
  expect(screen.getByText('1:30')).toBeVisible();
  fireEvent.click(button('Pause North Window'));
  fireEvent.pause(video);
  fireEvent.click(button('Play North Window'));
  expect(play).toHaveBeenCalledTimes(2);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  expect(pause).toHaveBeenCalled();
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  expect(play).toHaveBeenCalledTimes(3);
  pause.mockClear();
  see(0, 1);
  expect(pause).toHaveBeenCalled();
});

it.each(['reduced-motion', 'reduced-data'])(
  'waits for play with %s, keeps the poster on failure and retries',
  pref => {
    preference = pref;
    const { container } = render(<ChatFilm {...props} width={300} />);
    see(1);
    see(1, 1);
    const video = container.querySelector('video')!;
    expect(Number.parseFloat(video.parentElement!.style.aspectRatio)).toBe(0.8);
    expect(video).not.toHaveAttribute('src');
    fireEvent.click(button('Play North Window'));
    expect(play).toHaveBeenCalledOnce();
    fireEvent.error(video);
    expect(screen.getByRole('status')).toHaveTextContent(
      "This film didn't load"
    );
    fireEvent.click(button('Try Again'));
    expect(play).toHaveBeenCalledTimes(2);
  }
);

it('gives width to one film, pauses the other and releases it on Escape', () => {
  render(
    <>
      <ChatFilm {...props} />
      <ChatFilm {...props} title='Second' />
    </>
  );
  for (let i = 0; i < 4; i++) see(1, i);
  const [first, second] = screen.getAllByRole('button', {
    name: 'Open to full width',
  });
  expect(play).toHaveBeenCalledTimes(2);
  pause.mockClear();
  fireEvent.click(first);
  expect(button('Back to normal width')).toBe(first);
  expect(pause).toHaveBeenCalled();
  fireEvent.click(second);
  expect(button('Back to normal width')).toBe(second);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(
    screen.getAllByRole('button', { name: 'Open to full width' })
  ).toHaveLength(2);
});

it('remembers sound in the tab and respects reduced transparency', () => {
  preference = 'reduced-transparency';
  const view = render(
    <div data-testid='chat-workspace'>
      <ChatFilm {...props} />
    </div>
  );
  see(1);
  see(1, 1);
  expect(view.container.querySelector('canvas')).toBeNull();
  expect(view.container.querySelector('video')?.muted).toBe(true);
  fireEvent.click(button('Turn sound on'));
  view.unmount();
  render(<ChatFilm {...props} />);
  expect(button('Turn sound off')).toBeVisible();
});

it('uses the local file dimensions and only restores saved video parts for their own message', async () => {
  const file = {
    type: 'file' as const,
    url: src,
    mediaType: 'video/mp4',
    filename: 'take.mp4',
  };
  rememberFilms('turn', [
    file,
    { ...file, url: 'blob:temp' },
    { ...file, mediaType: 'image/png' },
  ]);
  expect(restoredFilms('turn')).toEqual([file]);
  const saved = {
    role: 'user',
    id: 'server',
    clientMessageId: 'turn',
    content: ATTACHMENT_ONLY_MESSAGE_TEXT,
    createdAt: '2026-01-01',
  };
  expect(hydrateTimelineMessage(saved).parts).toEqual([file]);
  expect(
    hydrateTimelineMessage({ ...saved, role: 'assistant' }).parts
  ).not.toContainEqual(file);
  expect(restoredFilms('other')).toEqual([]);
  expect(filmMessageText(ATTACHMENT_ONLY_MESSAGE_TEXT, [file])).toBe('');
  expect(filmMessageText('hello', [file])).toBe('hello');
  const create = vi.spyOn(document, 'createElement');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('poster');
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = () => 'blob:local';
      static revokeObjectURL = vi.fn();
    }
  );
  const result = filmPreview(
    new File(['data'], 'take.mp4'),
    new AbortController().signal
  );
  const video = create.mock.results[0].value;
  Object.defineProperties(video, {
    videoWidth: { value: 720 },
    videoHeight: { value: 900 },
  });
  fireEvent.loadedData(video);
  rememberPreview(src, await result);
  expect(readPreview(src)).toEqual({
    width: 720,
    height: 900,
    poster: 'poster',
  });
});

it('keeps accessible controls after the browser denies autoplay', async () => {
  play.mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'));
  const { container } = render(<ChatFilm {...props} />);
  see(1);
  await act(async () => {
    see(1, 1);
  });
  expect(button('Play North Window')).toBeVisible();
  await expectNoA11yViolations(container);
  fireEvent.click(button('Play North Window'));
  expect(play).toHaveBeenCalledTimes(2);
});

it('samples the visible film and fades the wash on leaving the panel', async () => {
  const putImageData = vi.fn();
  const close = vi.fn();
  vi.stubGlobal(
    'VideoFrame',
    class {
      format = 'I420';
      colorSpace = { matrix: 'bt709', fullRange: false };
      codedWidth = 12;
      codedHeight = 8;
      close = close;
      async copyTo(line: Uint8Array) {
        line.fill(128);
        return [{ offset: 0 }, { offset: 24 }, { offset: 30 }];
      }
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    function (this: HTMLCanvasElement) {
      return {
        canvas: this,
        createImageData: () => ({ data: new Uint8ClampedArray(24) }),
        putImageData,
      } as unknown as CanvasRenderingContext2D;
    }
  );
  const { container } = render(
    <div data-testid='chat-workspace'>
      <div data-testid='chat-message-scroll'>
        <ChatFilm {...props} />
      </div>
    </div>
  );
  const media = container.querySelector('video')!;
  Object.defineProperty(media, 'readyState', { value: 4 });
  see(1);
  await act(async () => {
    see(1, 1);
  });
  const wash = container.querySelector('canvas');
  expect(wash).toHaveStyle('opacity: 0.35');
  expect(putImageData).toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
  expect(putImageData.mock.calls[0][0].data.slice(0, 4)).toEqual(
    new Uint8ClampedArray([130, 130, 130, 255])
  );
  fireEvent.click(button('Open to full width'));
  expect(wash).toHaveStyle('opacity: 1');
  see(0, 1);
  expect(wash).toHaveStyle('opacity: 0');
});
