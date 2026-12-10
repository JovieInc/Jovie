import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VALUES_COPY } from '@/data/valuesCopy';
import { ValuesPageContent } from './ValuesPageContent';

describe('ValuesPageContent', () => {
  it('renders creator outcome rows with explanatory detail lines', () => {
    render(<ValuesPageContent />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      VALUES_COPY.headline
    );
    for (const item of VALUES_COPY.items) {
      expect(screen.getByRole('heading', { name: item.title })).toBeVisible();
      expect(screen.getByText(item.detail)).toBeVisible();
    }
  });
});
