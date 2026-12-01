import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { LyricsHeader } from './LyricsHeader';

describe('LyricsHeader', () => {
  it('renders artist › title as a breadcrumb', () => {
    render(
      <LyricsHeader track={{ artist: 'Bahamas', title: 'Lost in the Light' }} />
    );
    expect(screen.getByText('Bahamas')).toBeInTheDocument();
    expect(screen.getByText('Lost in the Light')).toBeInTheDocument();
  });

  it('renders artist as plain text when onArtistClick is omitted', () => {
    const { container } = render(
      <LyricsHeader track={{ artist: 'Bahamas', title: 'Lost in the Light' }} />
    );
    expect(container.querySelector('button')).toBeNull();
  });

  it('renders artist as a button when onArtistClick is provided', () => {
    const onArtistClick = vi.fn();
    render(
      <LyricsHeader
        track={{ artist: 'Bahamas', title: 'Lost in the Light' }}
        onArtistClick={onArtistClick}
      />
    );
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
    fireEvent.click(screen.getByText('Bahamas'));
    expect(onArtistClick).toHaveBeenCalledOnce();
  });
});

describe('JOV-5466 token retire', () => {
  it('does not keep retired --linear-app-* tokens', () => {
    const source = readFileSync(
      resolve(__dirname, './LyricsHeader.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/--linear-app-/);
  });
});

describe('LyricsHeader muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <LyricsHeader track={{ artist: 'Bahamas', title: 'Lost in the Light' }} />
    );
    expectTertiaryNotQuaternary();
  });
});
