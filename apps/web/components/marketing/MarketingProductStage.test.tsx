import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingProductStage } from './MarketingProductStage';

describe('MarketingProductStage', () => {
  it('frames the product on a 1px rounded edge under one light', () => {
    const { container } = render(
      <MarketingProductStage testId='stage'>
        <p>Live product</p>
      </MarketingProductStage>
    );
    const frame = screen.getByTestId('stage');
    expect(frame).toHaveClass('marketing-rounded-frame', 'border');
    expect(frame).toHaveTextContent('Live product');
    const stage = container.firstElementChild;
    expect(stage).toHaveAttribute('data-stage-fit', 'crop');
    expect(stage).toHaveAttribute('data-stage-subject', 'panel');
    expect(
      stage?.querySelectorAll('.marketing-product-stage__light')
    ).toHaveLength(1);
  });

  it('keeps contained demos clear of the foot fade', () => {
    const { container } = render(
      <MarketingProductStage testId='stage' fit='contain'>
        <button type='button'>Try it</button>
      </MarketingProductStage>
    );
    expect(container.firstElementChild).toHaveAttribute(
      'data-stage-fit',
      'contain'
    );
    expect(screen.getByRole('button', { name: 'Try it' })).toBeVisible();
  });

  it('marks phone shots so mobile lifts them inside the stage', () => {
    const { container } = render(
      <MarketingProductStage testId='stage' fit='contain' subject='phone'>
        <p>Phone card</p>
      </MarketingProductStage>
    );
    expect(container.firstElementChild).toHaveAttribute(
      'data-stage-subject',
      'phone'
    );
  });
});
