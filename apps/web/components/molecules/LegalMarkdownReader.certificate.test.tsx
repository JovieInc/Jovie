import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LegalMarkdownReader } from './LegalMarkdownReader';

describe('LegalMarkdownReader accessibility', () => {
  it('has no axe violations for a legal document with a wide table', async () => {
    const { container } = render(
      <LegalMarkdownReader
        html={
          '<h2>Overview</h2><p>How Jovie handles data.</p><table><tr><th>Region</th></tr><tr><td>EEA</td></tr></table>'
        }
      />
    );

    expect(container.querySelector('table')).toHaveAttribute('tabindex', '0');
    await expectNoA11yViolations(container);
  });
});
