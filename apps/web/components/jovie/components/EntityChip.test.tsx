import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fastRender } from '@/tests/utils/fast-render';
import { EntityChip } from './EntityChip';

vi.mock('next/image', () => ({
  default: ({ src, alt, ...rest }: ComponentProps<'img'>) => (
    <img src={src as string} alt={alt ?? ''} {...rest} />
  ),
}));

describe('EntityChip', () => {
  it('renders the label and kind-specific accent CSS variable', () => {
    fastRender(
      <EntityChip
        data={{ kind: 'release', id: 'rel_1', label: 'Sober' }}
        variant='transcript'
      />
    );
    const chip = screen.getByTestId('entity-chip');
    expect(chip.textContent).toContain('Sober');
    expect(chip.getAttribute('data-entity-kind')).toBe('release');
    expect(chip.style.getPropertyValue('--jovie-entity-accent')).toBe(
      'var(--system-b-entity-chip-release-accent)'
    );
  });

  it.each([
    ['release', 'var(--system-b-entity-chip-release-accent)'],
    ['artist', 'var(--system-b-entity-chip-artist-accent)'],
    ['track', 'var(--system-b-entity-chip-track-accent)'],
    ['event', 'var(--system-b-entity-chip-event-accent)'],
    ['profile', 'var(--system-b-entity-chip-profile-accent)'],
  ] as const)('maps kind=%s to the correct accent variable', (kind, accent) => {
    fastRender(
      <EntityChip
        data={{ kind, id: `${kind}_1`, label: `${kind} label` }}
        variant='transcript'
      />
    );
    expect(
      screen
        .getByTestId('entity-chip')
        .style.getPropertyValue('--jovie-entity-accent')
    ).toBe(accent);
  });

  it.each([
    ['release', 'Release'],
    ['artist', 'Artist'],
    ['track', 'Track'],
    ['event', 'Event'],
    ['profile', 'Profile'],
  ] as const)('prefixes the tooltip for kind=%s with %s', (kind, prefix) => {
    fastRender(
      <EntityChip
        data={{ kind, id: `${kind}_1`, label: 'Tim White' }}
        variant='transcript'
      />
    );
    const chip = screen.getByTestId('entity-chip');
    expect(chip.getAttribute('title')).toBe(`${prefix}: Tim White`);
    expect(chip.getAttribute('data-entity-kind')).toBe(kind);
  });

  it('keeps entity chip tones on System B aliases instead of legacy Geist tokens', () => {
    fastRender(
      <EntityChip
        data={{ kind: 'artist', id: 'artist_1', label: 'Tim White' }}
        variant='transcript'
      />
    );

    const accent = screen
      .getByTestId('entity-chip')
      .style.getPropertyValue('--jovie-entity-accent');
    expect(accent).toContain('--system-b-entity-chip-artist-accent');
    expect(accent).not.toContain('geist');
  });

  it('uses a kind glyph when an unavailable reference has a thumbnail', () => {
    fastRender(
      <EntityChip
        data={{
          kind: 'release',
          id: 'rel_missing',
          label: 'Unavailable reference',
          thumbnail: 'https://example.com/artwork.jpg',
        }}
        state='unavailable'
        variant='transcript'
      />
    );

    expect(screen.getByTestId('entity-chip-kind-icon')).toBeInTheDocument();
    expect(
      screen.queryByTestId('entity-chip-thumbnail')
    ).not.toBeInTheDocument();
  });

  it('renders thumbnail when provided', () => {
    fastRender(
      <EntityChip
        data={{
          kind: 'release',
          id: 'rel_1',
          label: 'Sober',
          thumbnail: 'https://example.com/artwork.jpg',
        }}
        variant='transcript'
      />
    );
    const img = screen.getByTestId('entity-chip').querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://example.com/artwork.jpg');
  });

  it('falls back to accent dot when thumbnail is missing', () => {
    fastRender(
      <EntityChip
        data={{ kind: 'release', id: 'rel_1', label: 'Sober' }}
        variant='transcript'
      />
    );
    const chip = screen.getByTestId('entity-chip');
    expect(chip.querySelector('img')).toBeNull();
    // dot is the inner span with aria-hidden
    expect(chip.querySelector('span[aria-hidden]')).toBeTruthy();
  });

  it('renders as a non-interactive <span> (no nested buttons trap)', () => {
    fastRender(
      <EntityChip
        data={{ kind: 'release', id: 'rel_1', label: 'Sober' }}
        variant='transcript'
      />
    );
    const chip = screen.getByTestId('entity-chip');
    expect(chip.tagName).toBe('SPAN');
    // No internal <button> for the chip itself (the remove button is only
    // present when onRemove is supplied).
    expect(chip.querySelector('button')).toBeNull();
  });

  it.each([
    ['release', 'work'],
    ['track', 'work'],
    ['artist', 'people'],
    ['profile', 'people'],
    ['event', 'events'],
  ] as const)('maps %s chips to the %s accent group', (kind, group) => {
    fastRender(
      <EntityChip
        data={{ kind, id: 'id_1', label: 'Name' }}
        variant='transcript'
      />
    );
    const chip = screen.getByTestId('entity-chip');
    expect(chip).toHaveAttribute('data-entity-group', group);
    expect(chip).toHaveClass('system-b-entity-chip');
    expect(chip).not.toHaveAttribute('data-entity-tone');
  });

  it('renders a remove button only when onRemove is supplied', () => {
    const handleRemove = vi.fn();
    fastRender(
      <EntityChip
        data={{ kind: 'release', id: 'rel_1', label: 'Sober' }}
        variant='input'
        onRemove={handleRemove}
      />
    );
    expect(screen.getByRole('button', { name: /Remove Sober/i })).toBeTruthy();
  });
});

describe('EntityChip remove PlainButton', () => {
  it('renders a type=button remove control that fires onRemove on userEvent.click', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    fastRender(
      <EntityChip
        data={{ kind: 'release', id: 'rel_1', label: 'Sober' }}
        variant='transcript'
        onRemove={onRemove}
      />
    );
    const remove = screen.getByRole('button', { name: 'Remove Sober' });
    expect(remove).toHaveAttribute('type', 'button');
    await user.click(remove);
    expect(onRemove).toHaveBeenCalledOnce();
  });
});
