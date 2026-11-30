import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomeSurveyRenderFixture } from './HomeSurveyRenderFixture';

describe('Home survey render fixture', () => {
  it('renders the real scroll owner and completes the survey presentation without a request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<HomeSurveyRenderFixture />);
    const survey = screen.getByTestId('pmf-survey-card');
    expect(
      survey.closest('[data-testid="opportunity-inbox-scroll"]')
    ).not.toBeNull();
    expect(
      screen.getByTestId('app-shell-mobile-bottom-surface')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Very Disappointed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }));
    await waitFor(() =>
      expect(screen.getByText('Thanks for answering')).toBeInTheDocument()
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
