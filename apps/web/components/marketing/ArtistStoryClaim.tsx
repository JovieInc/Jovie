import { Button } from '@jovie/ui';
import Link from 'next/link';
import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_PROFILE } from '@/data/marketing/artistStories';

export function ArtistStoryClaim() {
  return (
    <div className='story-action'>
      <Button asChild size='marketing'>
        <Link href={APP_ROUTES.START}>{CLAIM_PROFILE}</Link>
      </Button>
    </div>
  );
}
