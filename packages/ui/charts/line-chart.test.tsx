import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { chartTokens, LineChart, METRIC_COLOR } from './line-chart';

const fixtures: {
  name: string;
  values: readonly (number | null)[];
  paths: number;
  marks: number;
}[] = [
  { name: 'empty', values: [], paths: 0, marks: 0 },
  { name: 'one point', values: [3], paths: 0, marks: 1 },
  { name: 'zeros', values: [0, 0, 0], paths: 1, marks: 0 },
  { name: 'negative', values: [-3, -2, -1], paths: 1, marks: 0 },
  {
    name: '10,000 points',
    values: Array.from({ length: 10_000 }, (_, i) => i % 13),
    paths: 1,
    marks: 0,
  },
  { name: 'gap', values: [1, 2, null, 3, 4], paths: 2, marks: 0 },
  {
    name: 'extremes',
    values: [-Number.MAX_VALUE, Number.MAX_VALUE],
    paths: 1,
    marks: 0,
  },
];

describe.each(['line', 'area', 'sparkline'] as const)('%s chart', form => {
  it.each(fixtures)(
    'plots $name with finite coordinates',
    ({ values, paths, marks }) => {
      const { container } = render(
        <LineChart
          form={form}
          series={[{ id: 'fixture', values, metric: 'streams' }]}
        />
      );
      const strokes = container.querySelectorAll('path[stroke]');
      expect(strokes).toHaveLength(paths);
      expect(container.querySelectorAll('circle')).toHaveLength(marks);
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
      for (const stroke of strokes) {
        expect(stroke.getAttribute('d')).toContain('C');
        expect(stroke.getAttribute('stroke')).toBe(METRIC_COLOR.streams);
        expect(stroke.getAttribute('stroke-width')).toBe(
          String(
            form === 'sparkline'
              ? chartTokens.compactStroke
              : chartTokens.stroke
          )
        );
      }
    }
  );
});

it('draws a full-width smooth area with no baseline and a private gradient', () => {
  const chart = (
    <LineChart
      form='area'
      series={[{ id: 'people', values: [0, 4, 10], metric: 'other' }]}
      fullBleed={{ line: 'blue', fill: 'skyblue' }}
    />
  );
  const { container } = render(
    <>
      {chart}
      {chart}
    </>
  );
  const ids = Array.from(
    container.querySelectorAll('linearGradient'),
    g => g.id
  );
  expect(new Set(ids).size).toBe(2);
  expect(container.querySelector('line')).toBeNull();
  const path = container.querySelector('path[stroke]');
  expect(path?.getAttribute('d')).toMatch(/^M0,.*C.*400,/);
  expect(path).toHaveAttribute('stroke-width', '1.6');
  expect(container.querySelector('stop')).toHaveAttribute(
    'stop-opacity',
    '0.34'
  );
});
