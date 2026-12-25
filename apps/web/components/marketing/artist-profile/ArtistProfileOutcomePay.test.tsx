import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { PAY_PAGE_COPY } from '@/data/marketing/payPageCopy';
import { ArtistProfileOutcomePay } from './ArtistProfileOutcomePay';

// The picture loads on demand; have it ready before the first render.
beforeAll(() => import('../PaySheetPreview'));

describe('ArtistProfileOutcomePay', () => {
  it('shows the shared pay preview for the demo artist', async () => {
    render(<ArtistProfileOutcomePay />);
    const picture = await screen.findByRole('img', {
      name: PAY_PAGE_COPY.hero.productLabel,
    });
    expect(picture).toHaveTextContent('Pay Ivo Lindqvist');
    expect(picture.querySelector('.ap-outcomes__pay')).not.toBeNull();
  });
});
