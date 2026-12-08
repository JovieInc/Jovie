import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SettingsAudienceRenderFixture } from './SettingsAudienceRenderFixture';

describe('Settings audience render fixture', () => {
  it('renders configured pixels and a gated plan lock without dead-end copy', () => {
    render(<SettingsAudienceRenderFixture />);
    const fixture = screen.getByTestId('settings-audience-render-fixture');
    const configured = within(
      screen.getByTestId('settings-audience-pixels-configured')
    );
    expect(configured.getByText('Pixel tracking')).toBeInTheDocument();
    expect(
      configured.getByText('Facebook Conversions API')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('settings-audience-pixels-gated')).getByText(
        'Enable pixel tracking'
      )
    ).toBeInTheDocument();
    expect(fixture.textContent).not.toMatch(/coming soon/i);
  });
});
