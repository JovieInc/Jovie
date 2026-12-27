import { PaySection } from '@/components/organisms/PaySection';
import {
  DEMO_ARTIST_PUBLIC_HANDLE,
  IVO_NAME,
} from '@/lib/demo-artist-releases';
import { cn } from '@/lib/utils';

/**
 * The live pay content, for looking at only. PaySection rather than PayView:
 * PayView asks the server whether the artist takes cards.
 */
export function PaySheetPreview({
  label,
  className,
}: Readonly<{ label: string; className?: string }>) {
  return (
    <div role='img' aria-label={label} className='h-full'>
      <div inert className='h-full bg-(--profile-drawer-bg)'>
        <div className={cn('flex flex-col items-center px-5 pt-6', className)}>
          <p className='pb-6 text-mid font-semibold text-primary-token'>
            {`Pay ${IVO_NAME}`}
          </p>
          <PaySection
            handle={DEMO_ARTIST_PUBLIC_HANDLE}
            venmoLink='https://venmo.com/'
          />
        </div>
      </div>
    </div>
  );
}
