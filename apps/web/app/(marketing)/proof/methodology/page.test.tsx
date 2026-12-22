import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PROOF_METHODOLOGY_PAGE_COPY } from '@/data/marketing/proofMethodologyPageCopy';
import ProofMethodologyPage, { metadata } from './page';

describe('proof methodology page', () => {
  it('renders the registry methodology under one page heading', () => {
    render(<ProofMethodologyPage />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'How Jovie measures its numbers',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'What Each Number Means' })
    ).toBeInTheDocument();
    expect(document.getElementById('accounts_total')).not.toBeNull();
  });

  it('has a canonical URL on the methodology route', () => {
    expect(String(metadata.alternates?.canonical)).toMatch(
      /\/proof\/methodology$/u
    );
  });

  it('renders its lede from the data layer', () => {
    expect(PROOF_METHODOLOGY_PAGE_COPY.lede).toBe(
      'Every number on Jovie comes from one list. This page is generated from that list.'
    );
    render(<ProofMethodologyPage />);
    expect(
      screen.getByText(PROOF_METHODOLOGY_PAGE_COPY.lede)
    ).toBeInTheDocument();
  });
});
