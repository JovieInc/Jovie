import { readFileSync } from 'node:fs';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { muteArtwork } from './muted-artwork';
import { TableArtwork } from './TableArtwork';
import styles from './TableArtwork.module.css';

const id = 'beaff4dce94552eb07a7d138';
const full = `https://i.scdn.co/image/ab67616d0000b273${id}`;
const small = `https://i.scdn.co/image/ab67616d00001e02${id}`;

const tokens = ['#11afff', '#a982ff', '#ff48d2'];

describe('TableArtwork', () => {
  it('isolates the muted layer from avatars and retries display-only hosts without CORS', () => {
    const { container } = render(
      <table>
        <tbody>
          <tr>
            <td>
              <TableArtwork src='/cover.png' title='Song' size={40} />
            </td>
            <td>
              <img alt='Artist' src='/person.png' />
            </td>
          </tr>
        </tbody>
      </table>
    );
    const [cover, avatar] = container.querySelectorAll('img');
    expect(cover.parentElement).toHaveClass(styles.muted);
    expect(avatar.closest('.' + styles.muted)).toBeNull();
    expect(cover.crossOrigin).toBe('anonymous');
    fireEvent.error(cover);
    expect(container.querySelector('img')).not.toHaveAttribute('crossorigin');
  });
  it('requests the 300px Spotify cover and falls back to the original once', () => {
    const { container } = render(
      <TableArtwork src={full} title='Song' size={40} />
    );
    const cover = () => container.querySelector('img');
    expect(cover()).toHaveAttribute('src', small);
    expect(cover()?.crossOrigin).toBe('anonymous');
    fireEvent.error(cover()!);
    expect(cover()).toHaveAttribute('src', full);
    expect(cover()?.crossOrigin).toBe('anonymous');
    fireEvent.error(cover()!);
    expect(cover()).toHaveAttribute('src', full);
    expect(cover()).not.toHaveAttribute('crossorigin');
    fireEvent.error(cover()!);
    expect(cover()).toBeNull();
  });
  it.each([
    ['a slot too large for 300px at 2x', full, 151],
    ['another Spotify size', small.replace('00001e02', '00004851'), 40],
    [
      'an artist photo',
      full.replace('ab67616d0000b273', 'ab6761610000e5eb'),
      40,
    ],
    ['a query string', `${full}?v=1`, 40],
    ['a short id', full.slice(0, -1), 40],
    ['another host', full.replace('i.scdn.co', 'example.com'), 40],
  ])('leaves %s unchanged', (_name, src, size) => {
    const { container } = render(
      <TableArtwork src={src} title='Song' size={size} />
    );
    expect(container.querySelector('img')).toHaveAttribute('src', src);
  });
  it('restores the original for interactive rows only with hover capability and respects reduced motion', () => {
    const css = readFileSync(
      'components/shell/TableArtwork.module.css',
      'utf8'
    );
    const interactive = css
      .split('@media (hover: hover)')[1]
      .split('@media')[0];
    for (const state of [
      ':hover',
      ':focus-within',
      '[aria-selected="true"]',
      '[data-selected="true"]',
      '[data-state="open"]',
    ]) {
      expect(interactive).toContain(state);
    }
    expect(interactive).toContain('--cover-opacity: 1');
    expect(interactive).toContain('--muted-opacity: 0');
    expect(css.split('@media (prefers-reduced-motion: reduce)')[1]).toContain(
      'transition: none'
    );
  });
  it.each([
    [255, 110, 0],
    [255, 0, 0],
    [5, 5, 5],
    [251, 251, 251],
  ])('neutralizes non-accent pixels (%i,%i,%i)', (r, g, b) => {
    const pixel = new Uint8ClampedArray([r, g, b, 255]);
    muteArtwork(pixel, tokens);
    expect([...pixel]).toEqual([pixel[0], pixel[0], pixel[0], 255]);
  });
  it.each([
    [17, 175, 255],
    [169, 130, 255],
    [255, 72, 210],
  ])('keeps token hues (%i,%i,%i)', (r, g, b) => {
    const pixel = new Uint8ClampedArray([r, g, b, 255]);
    muteArtwork(pixel, tokens);
    expect(pixel[2]).toBeGreaterThan(pixel[1]);
    expect(pixel[0]).not.toBe(pixel[1]);
  });
  it('clips the outer one percent and ignores transparent padding', () => {
    const values = [0, ...Array(49).fill(80), ...Array(49).fill(180), 255];
    const pixels = new Uint8ClampedArray([
      ...values.flatMap(v => [v, v, v, 255]),
      0,
      0,
      0,
      0,
    ]);
    muteArtwork(pixels, tokens);
    expect(pixels[4]).toBe(0);
    expect(pixels[392]).toBe(255);
  });
});
