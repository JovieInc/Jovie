import { MobileWebScreen } from '@/components/marketing/device/DeviceScreen';
import { cn } from '@/lib/utils';
import './ArtistProfilePhoneFrame.css';

export type ArtistProfilePhoneFrameSize = 'lg' | 'md' | 'sm' | 'fluid';

interface ArtistProfilePhoneFrameProps {
  readonly className?: string;
  readonly children: React.ReactNode;
  /** `fluid` fills its column. */
  readonly size?: ArtistProfilePhoneFrameSize;
  /** Below 64rem, shorten the screen; the caller picks which part shows. */
  readonly cropBelowDesktop?: boolean;
}

/**
 * Live public-profile preview. The profile is mobile web, so it renders
 * bezel-free (see components/marketing/device/deviceBezels.ts); only the
 * size variants live here.
 */
export function ArtistProfilePhoneFrame({
  className,
  children,
  size = 'lg',
  cropBelowDesktop = false,
}: Readonly<ArtistProfilePhoneFrameProps>) {
  return (
    <div
      className={cn('ap-phone-frame', className)}
      data-size={size}
      data-crop={cropBelowDesktop ? 'below-desktop' : undefined}
    >
      <MobileWebScreen className='ap-phone-frame__screen'>
        <div className='ap-phone-frame__viewport'>{children}</div>
      </MobileWebScreen>
    </div>
  );
}
