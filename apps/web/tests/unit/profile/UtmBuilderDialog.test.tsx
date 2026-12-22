import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UtmBuilderDialog } from '@/features/profile/UtmBuilderDialog';

const copyToClipboard = vi.hoisted(() => vi.fn().mockResolvedValue(true));

vi.mock('@/hooks/useClipboard', () => ({ copyToClipboard }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe('UtmBuilderDialog', () => {
  const baseUrl = 'https://jov.ie/tim';

  it('shows the bare URL until params are entered', () => {
    render(<UtmBuilderDialog open onClose={vi.fn()} baseUrl={baseUrl} />);
    expect(screen.getByText(baseUrl)).toBeInTheDocument();

    const sourceLabel = screen.getByText('Source');
    expect(sourceLabel).toHaveAttribute('data-required', 'true');
    expect(sourceLabel.closest('div')).toHaveClass('grid', 'gap-1.5');
  });

  it('appends only non-empty utm params and copies the result', async () => {
    render(<UtmBuilderDialog open onClose={vi.fn()} baseUrl={baseUrl} />);

    fireEvent.change(screen.getByLabelText(/source/i), {
      target: { value: 'instagram' },
    });
    fireEvent.change(screen.getByLabelText(/campaign/i), {
      target: { value: 'summer tour' },
    });

    // Empty fields (medium/term/content) must be omitted; spaces are encoded.
    const expected =
      'https://jov.ie/tim?utm_source=instagram&utm_campaign=summer+tour';
    expect(screen.getByText(expected)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /copy link/i }));
    expect(copyToClipboard).toHaveBeenCalledWith(expected);
  });

  it('disables Copy/Open and names the rule until a source is entered', () => {
    copyToClipboard.mockClear();
    render(<UtmBuilderDialog open onClose={vi.fn()} baseUrl={baseUrl} />);

    const copyButton = screen.getByRole('button', { name: /copy link/i });
    const openButton = screen.getByRole('button', { name: /open/i });
    expect(copyButton).toBeDisabled();
    expect(openButton).toBeDisabled();
    expect(
      screen.getByText(/add a source .* to create your tracking link/i)
    ).toBeInTheDocument();

    fireEvent.click(copyButton);
    expect(copyToClipboard).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/source/i), {
      target: { value: 'instagram' },
    });
    expect(copyButton).toBeEnabled();
    expect(openButton).toBeEnabled();
    expect(
      screen.queryByText(/add a source .* to create your tracking link/i)
    ).not.toBeInTheDocument();
  });

  it('renders filled fields inline when embedded', () => {
    render(
      <UtmBuilderDialog
        embedded
        open
        baseUrl='https://jov.ie/you'
        initialValues={{
          utm_source: 'newsletter',
          utm_medium: 'email',
          utm_campaign: 'spring-launch',
          utm_content: 'header',
        }}
      />
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('utm-builder')).toBeInTheDocument();
    expect(screen.getByLabelText(/source/i)).toHaveValue('newsletter');
    expect(
      screen.getByText(
        'https://jov.ie/you?utm_source=newsletter&utm_medium=email&utm_campaign=spring-launch&utm_content=header'
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/add a source .* to create your tracking link/i)
    ).not.toBeInTheDocument();
  });
});
