import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { DrawerHero } from './DrawerHero';

describe('DrawerHero', () => {
  it('renders the title', () => {
    render(<DrawerHero title='Lost in the Light' />);
    expect(screen.getByText('Lost in the Light')).toBeInTheDocument();
  });

  it('exposes the full title on hover when line clamping is enabled', () => {
    render(
      <DrawerHero
        title='A Very Long Release Title That Should Still Be Discoverable'
        stableLayout
        titleLineClamp={2}
      />
    );

    expect(
      screen.getByRole('heading', {
        name: 'A Very Long Release Title That Should Still Be Discoverable',
      })
    ).toHaveAttribute(
      'title',
      'A Very Long Release Title That Should Still Be Discoverable'
    );
  });

  it('renders subtitle when provided', () => {
    render(<DrawerHero title='Lost in the Light' subtitle='Bahamas' />);
    expect(screen.getByText('Bahamas')).toBeInTheDocument();
  });

  it('does not clamp the subtitle by default outside stable layout', () => {
    render(<DrawerHero title='Lost in the Light' subtitle='Bahamas' />);
    expect(screen.getByText('Bahamas')).not.toHaveClass('line-clamp-1');
  });

  it('uses truncate for one-line stable subtitles without changing child layout display', () => {
    render(
      <DrawerHero title='Lost in the Light' subtitle='Bahamas' stableLayout />
    );
    expect(screen.getByText('Bahamas')).toHaveClass('truncate');
    expect(screen.getByText('Bahamas')).not.toHaveClass('line-clamp-1');
  });

  it('renders the menu button only when onMenu is provided', () => {
    const a = render(<DrawerHero title='Test' />);
    expect(a.queryByLabelText('Drawer actions')).toBeNull();
    a.unmount();

    const b = render(<DrawerHero title='Test' onMenu={() => {}} />);
    expect(b.getByLabelText('Drawer actions')).toBeInTheDocument();
  });

  it('wraps artwork in a play button when onPlay is provided', () => {
    const onPlay = vi.fn();
    render(
      <DrawerHero
        title='Test'
        artwork={<div data-testid='art' />}
        onPlay={onPlay}
        playLabel='Play test track'
      />
    );
    fireEvent.click(screen.getByLabelText('Play test track'));
    expect(onPlay).toHaveBeenCalledOnce();
  });

  it('renders artwork as plain element when onPlay is omitted', () => {
    const { container } = render(
      <DrawerHero title='Test' artwork={<div data-testid='art' />} />
    );
    expect(
      container.querySelectorAll('button[aria-label^="Play"]').length
    ).toBe(0);
  });

  it('renders status badge + meta + trailing slots', () => {
    render(
      <DrawerHero
        title='Test'
        statusBadge={<span data-testid='status'>LIVE</span>}
        meta={<span data-testid='meta'>chip</span>}
        trailing={<span data-testid='trailing'>link</span>}
      />
    );
    expect(screen.getByTestId('status')).toBeInTheDocument();
    expect(screen.getByTestId('meta')).toBeInTheDocument();
    expect(screen.getByTestId('trailing')).toBeInTheDocument();
  });

  it('reserves stable subtitle and metadata slots when optional data is missing', () => {
    render(<DrawerHero title='Test' stableLayout />);

    expect(screen.getByRole('heading', { name: 'Test' })).toHaveClass(
      'line-clamp-2',
      'min-h-11'
    );
    expect(screen.getByTestId('drawer-hero-subtitle-slot')).toHaveClass(
      'invisible',
      'min-h-4'
    );
    expect(screen.getByTestId('drawer-hero-meta-slot')).toHaveClass(
      'invisible'
    );
  });

  it('keeps stable metadata in a single horizontal rail', () => {
    render(
      <DrawerHero
        title='Test'
        stableLayout
        meta={
          <>
            <span>Scheduled</span>
            <span>Single</span>
            <span>Spotify</span>
          </>
        }
      />
    );

    const rail = screen.getByTestId('drawer-hero-meta-slot').firstElementChild;
    expect(rail).toHaveClass('overflow-x-auto', 'whitespace-nowrap');
  });

  it('uses compact title geometry for rail density', () => {
    const { container } = render(
      <DrawerHero
        title='Lost in the Light'
        density='rail'
        stableLayout
        titleLineClamp={1}
      />
    );

    expect(
      container.querySelector('[data-density="rail"]')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Lost in the Light' })
    ).toHaveClass('text-sm', 'line-clamp-1', 'min-h-6');
  });

  it('keeps the drawer heading bounded by default', () => {
    const source = readFileSync(resolve(__dirname, './DrawerHero.tsx'), 'utf8');
    expect(source).toContain(
      'min-w-0 flex-1 font-semibold text-primary-token line-clamp-2'
    );
  });
});

describe('DrawerHero scale tokens', () => {
  it('keeps type and size utilities on scale tokens instead of arbitrary values', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(
      join(import.meta.dirname, 'DrawerHero.tsx'),
      'utf8'
    );

    expect(source).not.toMatch(/leading-\[16px\]/);
    expect(source).toContain('leading-4');
  });
});

describe('DrawerHero play glyph', () => {
  it('draws the play triangle through PlayIcon (JOV-12568)', () => {
    const source = readFileSync(resolve(__dirname, './DrawerHero.tsx'), 'utf8');

    expect(source).toContain('<PlayIcon');
    expect(source).toContain("from '@/components/atoms/PlayIcon'");
    expect(source).not.toContain('translate-x-px');
  });
});

describe('DrawerHero muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(<DrawerHero title='Lost in the Light' subtitle='Bahamas' />);
    expectTertiaryNotQuaternary();
  });
});

describe('DrawerHero accessibility', () => {
  it('has no axe violations with actions and metadata', async () => {
    const { container } = render(
      <DrawerHero
        title='Lost in the Light'
        subtitle='Bahamas · Earthtones'
        artwork={<div className='h-16 w-16 rounded-lg bg-surface-2' />}
        meta={<span>Single</span>}
        trailing={<span>jov.ie/bahamas/lost-in-the-light</span>}
        onPlay={vi.fn()}
        onMenu={vi.fn()}
      />
    );
    await expectNoA11yViolations(container);
  });
});
