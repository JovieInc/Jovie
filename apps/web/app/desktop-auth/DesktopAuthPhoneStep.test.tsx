import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  DesktopAuthPhoneStep,
  DesktopAuthPhoneStepActions,
  QR_CODE_SIZE,
  QR_QUIET_ZONE_MODULES,
} from './DesktopAuthPhoneStep';
import {
  DesktopAuthCancelButton,
  DesktopAuthStatus,
} from './DesktopAuthSharedView';

const SYNTHETIC_QR_SVG =
  '<svg viewBox="0 0 29 29"><path d="M0 0h7v7H0z"/></svg>';

function renderStep({
  qrError = null as string | null,
  qrSvg = SYNTHETIC_QR_SVG as string | null,
  onBack = vi.fn(),
  onCancel = vi.fn(),
} = {}) {
  const sectionRef = createRef<HTMLElement>();
  const view = render(
    <main>
      <DesktopAuthPhoneStep
        qrError={qrError}
        qrSvg={qrSvg}
        sectionRef={sectionRef}
        status={<DesktopAuthStatus id='status' text='Status text.' />}
        supportingCopy='Scan with your phone.'
      >
        <DesktopAuthPhoneStepActions
          cancelButton={<DesktopAuthCancelButton onCancel={onCancel} />}
          onBack={onBack}
        />
      </DesktopAuthPhoneStep>
    </main>
  );
  return { ...view, onBack, onCancel, sectionRef };
}

describe('DesktopAuthPhoneStep', () => {
  it('draws the QR as an unpadded white tile beside the heading and actions', async () => {
    const user = userEvent.setup();
    const { container, onBack, onCancel, sectionRef } = renderStep();

    const tile = screen.getByRole('img', {
      name: 'QR Code With Your Sign-in Link',
    });
    expect(tile).toHaveClass('size-48', 'bg-on-media');
    expect(tile.className).not.toMatch(/\bp-\d/);
    // The SVG renders as an image, never as injected markup.
    expect(tile.tagName).toBe('IMG');
    expect(tile.getAttribute('src')).toBe(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SYNTHETIC_QR_SVG)}`
    );
    expect(tile.querySelector('svg')).toBeNull();
    expect(QR_CODE_SIZE).toBe(192);
    expect(QR_QUIET_ZONE_MODULES).toBeGreaterThanOrEqual(4);
    expect(sectionRef.current).toBe(screen.getByTestId('desktop-auth-qr'));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Finish Signing In' })
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Status text.');

    await user.click(
      screen.getByRole('button', { name: 'Back To Sign-in Options' })
    );
    await user.click(screen.getByRole('button', { name: 'Cancel Sign-in' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('holds the tile size with a hidden placeholder while the QR loads', async () => {
    const { container } = renderStep({ qrSvg: null });

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    const placeholder = screen.getByTestId('desktop-auth-qr-tile');
    expect(placeholder).toHaveAttribute('aria-hidden', 'true');
    expect(placeholder).toHaveClass('size-48');
    expect(screen.getByTestId('desktop-auth-qr')).toHaveAttribute(
      'data-desktop-auth-state',
      'qr-loading'
    );
    await expectNoA11yViolations(container);
  });

  it('drops the tile when the QR fails and keeps the actions', async () => {
    const { container } = renderStep({ qrError: 'failed', qrSvg: null });

    expect(screen.queryByTestId('desktop-auth-qr-tile')).toBeNull();
    expect(screen.getByTestId('desktop-auth-qr')).toHaveAttribute(
      'data-desktop-auth-state',
      'qr-error'
    );
    expect(
      screen.getByRole('button', { name: 'Cancel Sign-in' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
