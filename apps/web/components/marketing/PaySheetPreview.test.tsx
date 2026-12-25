import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PaySheetPreview } from './PaySheetPreview';
import meta from './PaySheetPreview.stories';

describe('PaySheetPreview', () => {
  it('shows the demo artist’s pay content as one picture nobody can use', () => {
    const request = vi.spyOn(globalThis, 'fetch');
    render(<PaySheetPreview {...meta.args} className='sized' />);

    const picture = screen.getByRole('img', { name: meta.args.label });
    expect(picture).toHaveTextContent('Pay Ivo Lindqvist');
    expect(picture).toHaveTextContent('Pay $10 with Venmo');
    expect(picture.querySelector('.sized')).not.toBeNull();
    const controls = picture.querySelectorAll('button, a, input');
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      expect(control.closest('[inert]')).not.toBeNull();
    }
    expect(request).not.toHaveBeenCalled();
    request.mockRestore();
  });
});
