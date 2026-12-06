import { BatteryFull, Signal, Wifi } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import './MarketingDevice.css';

/**
 * Reference geometry: every measurement is authored at a 400px body and the
 * whole device scales linearly to `width` (one transform, no reflow).
 * Founder spec 2026-12-05: marketing product UI is built in code from the
 * real app components, never screenshots. Pen master: `gdPFP`.
 */
export const MARKETING_DEVICE_GEOMETRY = {
  referenceWidth: 400,
  referenceHeight: 840,
  /** Body corner radius, 0.16W. */
  radius: 64,
  /** Screen inset from the body edge, 0.0275W. */
  screenInset: 11,
  /** Status bar height, 0.13W. */
  statusBarHeight: 52,
  island: { width: 122, height: 36, radius: 18, top: 11 },
} as const;

export type MarketingDeviceCrop = 'none' | 'bottom';

interface MarketingDeviceProps {
  /** The real app component, rendered with fixture data. */
  readonly children: ReactNode;
  /** Accessible name for the device and what it shows. */
  readonly label: string;
  /** Rendered body width in CSS pixels. */
  readonly width?: number;
  /** `bottom` fades the lower third to the page and trims the box. */
  readonly crop?: MarketingDeviceCrop;
  /**
   * A decorative device exposes one image name and makes its content inert;
   * an interactive one keeps the live controls reachable.
   */
  readonly decorative?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

type DeviceStyle = CSSProperties & { readonly '--marketing-device-w': number };

function StatusBar() {
  return (
    <div className='marketing-device__status' aria-hidden='true'>
      <span className='marketing-device__time'>9:41</span>
      <span className='marketing-device__island' />
      <span className='marketing-device__indicators'>
        <Signal className='marketing-device__icon' strokeWidth={2.4} />
        <Wifi className='marketing-device__icon' strokeWidth={2.4} />
        <BatteryFull className='marketing-device__battery' strokeWidth={2} />
      </span>
    </div>
  );
}

export function MarketingDevice({
  children,
  label,
  width = 320,
  crop = 'none',
  decorative = false,
  className,
  testId,
}: Readonly<MarketingDeviceProps>) {
  const style: DeviceStyle = { '--marketing-device-w': width };
  const frame = {
    className: cn('marketing-device', className),
    style,
    'data-crop': crop,
    'data-testid': testId,
  };
  const device = (
    <>
      <div className='marketing-device__scale'>
        <div className='marketing-device__body'>
          <div className='marketing-device__screen'>
            <StatusBar />
            <div
              className='marketing-device__content'
              data-testid={testId ? `${testId}-content` : undefined}
              inert={decorative || undefined}
              aria-hidden={decorative || undefined}
            >
              {children}
            </div>
          </div>
        </div>
      </div>
      {crop === 'bottom' ? (
        <div className='marketing-device__falloff' aria-hidden='true' />
      ) : null}
    </>
  );

  return decorative ? (
    <div {...frame} role='img' aria-label={label}>
      {device}
    </div>
  ) : (
    <figure {...frame} aria-label={label}>
      {device}
    </figure>
  );
}
