import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WebsiteCheckStatus } from './WebsiteCheckStatus';

describe('WebsiteCheckStatus', () => {
  it('shows the list source, license and actual publication time to staff', () => {
    render(<WebsiteCheckStatus publishedAt='2026-12-25T20:05:00.000Z' />);
    expect(screen.getByText(/PhishDestroy \(MIT\)/)).toHaveTextContent(
      'List published 2026-12-25T20:05:00.000Z'
    );
  });

  it('explains the private fallback instead of claiming a check ran', () => {
    render(<WebsiteCheckStatus publishedAt={null} />);
    expect(screen.getByText(/New links stay private/)).toBeVisible();
    expect(screen.queryByText(/List published/)).not.toBeInTheDocument();
  });
});
