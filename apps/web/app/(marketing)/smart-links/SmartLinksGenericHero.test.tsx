import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SmartLinksLanding } from './SmartLinksLanding';

vi.mock('next/image', () => ({
  default: (props: { readonly alt: string; readonly src: string }) => (
    <img alt={props.alt} src={props.src} />
  ),
}));

describe('SmartLinksLanding generic hero', () => {
  afterEach(() => {
    delete process.env.FEATURE_MARKETING_GENERIC_CREATOR_NAV;
  });

  it('shows the approved headline alongside the music sections', () => {
    process.env.FEATURE_MARKETING_GENERIC_CREATOR_NAV = 'false';
    render(<SmartLinksLanding />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'One link for your release, wherever listeners stream.',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Make Every Link Sing.' })
    ).toBeInTheDocument();
  });

  it('shows the approved headline and a release example by default', () => {
    render(<SmartLinksLanding />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'One link for your release, wherever listeners stream.',
      })
    ).toBeInTheDocument();
    expect(screen.getByText(/Share a release/u)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'One link, three beats.',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Create a smart link.' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 2, name: 'Make Every Link Sing.' })
    ).not.toBeInTheDocument();
  });
});
