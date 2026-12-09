import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { CAPABILITY_EVIDENCE_FIXTURE } from '@/lib/admin/capability-evidence-fixtures';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProductEvidenceContent } from './ProductEvidenceContent';

it('renders observed evidence and links to releases after flag retirement', () => {
  render(
    <ProductEvidenceContent capabilityEvidence={CAPABILITY_EVIDENCE_FIXTURE} />
  );
  expect(screen.getByTestId('capability-evidence-matrix')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Inspect release entities →' })
  ).toHaveAttribute('href', APP_ROUTES.ADMIN_RELEASES);
  expect(
    screen.queryByRole('link', { name: 'Inspect feature state →' })
  ).not.toBeInTheDocument();
});

it('has no a11y violations with the observed record', async () => {
  const { container } = render(
    <ProductEvidenceContent capabilityEvidence={CAPABILITY_EVIDENCE_FIXTURE} />
  );
  await expectNoA11yViolations(container);
});
