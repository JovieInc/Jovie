import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { NavSectionLabel } from './NavSectionLabel';

describe('NavSectionLabel', () => {
  it('renders the caption for its section, axe-clean', async () => {
    const { container } = render(
      <NavSectionLabel sectionKey='follow-up'>Follow-up</NavSectionLabel>
    );
    await expectNoA11yViolations(container);
    expect(screen.getByText('Follow-up')).toHaveAttribute(
      'data-nav-section-label',
      'follow-up'
    );
  });

  it('renders nothing without a label', () => {
    const { container } = render(<NavSectionLabel sectionKey='primary' />);
    expect(container).toBeEmptyDOMElement();
  });
});
