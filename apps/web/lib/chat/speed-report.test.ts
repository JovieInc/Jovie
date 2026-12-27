import { expect, it } from 'vitest';
import { formatSpeed } from './speed-report';

it('keeps both surfaces and suppresses thin samples per metric, preserving real zeros', () => {
  const rows = formatSpeed([
    { surface: 'mac', metric: 'layout_shift', turns: 20, p50: 0, p95: 0.04 },
    { surface: 'web', metric: 'first_word_ms', turns: 19, p50: 10, p95: 40 },
  ]);
  expect(rows).toHaveLength(8);
  expect(rows[0]).toMatchObject({
    turns: 19,
    p50: '—',
    p95: '—',
    status: expect.stringContaining('Too few'),
  });
  expect(rows[1]).toMatchObject({ turns: 0, p50: '—' });
  expect(rows[6]).toMatchObject({
    surface: 'mac',
    turns: 20,
    p50: 0,
    p95: 0.04,
  });
});
