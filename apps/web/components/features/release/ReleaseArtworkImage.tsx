import Image from 'next/image';
import {
  ArtworkFrame,
  getArtworkFitClassName,
} from '@/components/atoms/ArtworkFrame';
import { cn } from '@/lib/utils';

interface ReleaseArtworkImageProps {
  readonly src: string;
  readonly alt: string;
  /** Rendered size in pixels; also the frame's radius scale. */
  readonly size: number;
  readonly priority?: boolean;
  readonly className?: string;
}

/**
 * Release cover art in the app's square artwork frame: scale-aware radius,
 * release art contained, never cropped.
 */
export function ReleaseArtworkImage({
  src,
  alt,
  size,
  priority = false,
  className,
}: ReleaseArtworkImageProps) {
  return (
    <ArtworkFrame size={size} className={cn('aspect-square', className)}>
      <Image
        src={src}
        alt={alt}
        width={size}
        height={size}
        priority={priority}
        className={cn('size-full', getArtworkFitClassName('release'))}
      />
    </ArtworkFrame>
  );
}
