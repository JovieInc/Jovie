import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ApprovalMotion } from './ApprovalMotion';

it('swaps immediately under reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const view = render(
    <ApprovalMotion active composer='Ask'>
      Review
    </ApprovalMotion>
  );
  view.rerender(
    <ApprovalMotion active={false} composer='Ask'>
      Review
    </ApprovalMotion>
  );
  expect(screen.queryByText('Review')).toBeNull();
  expect(screen.getByText('Ask')).toBeVisible();
  expect(view.container.querySelector('[style*=transform]')).toBeNull();
  vi.unstubAllGlobals();
  await expectNoA11yViolations(view.container);
});

it('compacts only a resting composer on downward scroll', () => {
  const view = render(
    <ApprovalMotion active composer='Ask'>
      Review
    </ApprovalMotion>
  );
  vi.stubGlobal('scrollY', 60);
  fireEvent.scroll(document);
  expect(screen.queryByRole('button')).toBeNull();
  view.rerender(<ApprovalMotion active={false} composer='Ask' />);
  fireEvent.scroll(document);
  expect(
    screen.getByRole('button', { name: 'Open Ask Jovie' })
  ).toBeInTheDocument();
  vi.stubGlobal('scrollY', 40);
  fireEvent.scroll(document);
  expect(screen.queryByRole('button')).toBeNull();
  vi.unstubAllGlobals();
});
it('turns the O counterclockwise and keeps reduced motion free of transforms', () => {
  const css = readFileSync(
    'components/jovie/approval/ApprovalBar.module.css',
    'utf8'
  );
  const turn = css.split('@keyframes turn {')[1];
  expect(
    [...turn.matchAll(/rotate\((-?\d+)deg\)/g)].map(m => Number(m[1]))
  ).toEqual([200, 0, -200]);
  const reduced = css
    .split('@media (prefers-reduced-motion: reduce)')[1]
    .split('@media')[0];
  expect(reduced).not.toMatch(/transform:|rotate\(/);
  expect(reduced).toContain('quarters 4s linear');
});
