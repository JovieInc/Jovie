import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as rightPanelRegistration from '@/hooks/useRegisterRightPanel';
import { HomeSurveyRenderFixture } from './HomeSurveyRenderFixture';

describe('Home survey render fixture', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders the real scroll owner and completes the survey presentation without a request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const registerPanelSpy = vi.spyOn(
      rightPanelRegistration,
      'useRegisterRightPanel'
    );
    render(<HomeSurveyRenderFixture />);
    // The inbox imports its real hydrator asynchronously. A quick survey
    // submission can finish before missing dashboard providers throw.
    await act(async () => vi.dynamicImportSettled());
    expect(registerPanelSpy).toHaveBeenCalled();
    const survey = screen.getByTestId('pmf-survey-card');
    expect(
      survey.closest('[data-testid="opportunity-inbox-scroll"]')
    ).not.toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'Start Chat' })
        .compareDocumentPosition(survey) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.getByTestId('app-shell-mobile-bottom-surface')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Very Disappointed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }));
    await waitFor(() =>
      expect(screen.getByText('Thanks for answering')).toBeInTheDocument()
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
