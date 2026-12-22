import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingStepStrip } from './MarketingStepStrip';

const steps = [
  { title: 'Paste your channel', description: 'An @handle or a link.' },
  { title: 'See three redos', description: 'Before next to after.' },
  { title: 'Connect to apply', description: 'Nothing changes until then.' },
] as const;

describe('MarketingStepStrip', () => {
  it('renders one titled article per step with the caller title class', async () => {
    const { container } = render(
      <MarketingStepStrip steps={steps} stepTitleClassName='text-lg' />
    );
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings.map(h => h.textContent)).toEqual(
      steps.map(step => step.title)
    );
    expect(headings[0]).toHaveClass('text-lg');
    expect(container.querySelectorAll('article')).toHaveLength(3);
    expect(container.querySelector('.font-mono')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('renders the optional per-step label', () => {
    const { container } = render(
      <MarketingStepStrip
        stepLabel={index => `Label ${index + 1}`}
        steps={steps}
        stepTitleClassName='mt-3'
      />
    );
    const labels = [...container.querySelectorAll('.font-mono')].map(
      node => node.textContent
    );
    expect(labels).toEqual(['Label 1', 'Label 2', 'Label 3']);
  });
});
