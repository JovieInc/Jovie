import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlatformSection } from './SettingsAdPixelsPlatforms';

describe('PlatformSection', () => {
  it('renders platform heading and configured badge', () => {
    render(
      <PlatformSection
        platform='Facebook Conversions API'
        platformKey='facebook'
        description='Track profile views.'
        pixelIdLabel='Pixel ID'
        pixelIdPlaceholder='123'
        pixelIdName='facebookPixelId'
        pixelIdValue=''
        tokenLabel='Access Token'
        tokenPlaceholder='token'
        tokenName='facebookAccessToken'
        tokenValue=''
        helpUrl='https://example.com'
        helpText='Get credentials'
        isConfigured={false}
        onPixelIdChange={vi.fn()}
        onTokenChange={vi.fn()}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'Facebook Conversions API' })
    ).toBeInTheDocument();
    expect(screen.getByText('Not configured')).toBeInTheDocument();
  });
});
