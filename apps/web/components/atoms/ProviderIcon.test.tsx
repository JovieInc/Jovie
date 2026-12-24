import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GENERIC_LINK_PATH } from '@/lib/provider-mark';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProviderIcon } from './ProviderIcon';

describe('ProviderIcon', () => {
  it('names a known provider icon when labelled', async () => {
    const { container } = render(
      <ProviderIcon provider='spotify' aria-label='Spotify' />
    );

    expect(screen.getByLabelText('Spotify')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass('h-5', 'w-5');
    expect(container.firstElementChild?.getAttribute('style')).toContain(
      'light-dark('
    );
    await expectNoA11yViolations(container);
  });

  it('hides a decorative icon from assistive technology', async () => {
    const { container } = render(
      <p>
        Listen on Spotify{' '}
        <ProviderIcon provider='spotify' className='h-4 w-4' />
      </p>
    );

    const icon = container.querySelector('svg');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('span')).toHaveClass('h-4', 'w-4');
    await expectNoA11yViolations(container);
  });

  it('names a generic link for a provider it does not know', async () => {
    const { container } = render(
      <ProviderIcon provider='unknown-provider' aria-label='Unknown provider' />
    );

    const icon = screen.getByLabelText('Unknown provider');
    expect(icon.tagName).toBe('svg');
    expect(icon.querySelector('path')).toHaveAttribute('d', GENERIC_LINK_PATH);
    expect(container.querySelector('.lucide-circle-help')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('draws monogram letters on a muted disc, not a solid blank circle', () => {
    const { container } = render(<ProviderIcon provider='bugs' />);
    const text = container.querySelector('text');
    expect(text).toHaveTextContent('B');
    expect(container.querySelector('path')).toHaveAttribute('opacity', '0.2');
  });

  it('names an unlabelled unknown provider instead of hiding it', () => {
    render(<ProviderIcon provider='not-a-dsp' />);
    expect(screen.getByRole('img', { name: 'Not A Dsp' })).toBeInTheDocument();
  });

  it('keeps a labelled provider row accessible in a right-to-left document', async () => {
    const providers = ['spotify', 'apple_music', 'deezer'] as const;
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <fieldset>
          <legend>منصات البث</legend>
          {providers.map(provider => (
            <ProviderIcon
              key={provider}
              provider={provider}
              aria-label={provider}
            />
          ))}
        </fieldset>
      </div>
    );

    for (const provider of providers)
      expect(screen.getByLabelText(provider)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
