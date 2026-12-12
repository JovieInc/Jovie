import { Button } from '@jovie/ui';
import Link from 'next/link';
import { AuthHandoffSurface } from '@/components/features/auth/AuthHandoffSurface';
import { APP_ROUTES } from '@/constants/routes';

export default function MobileAuthReturnPage() {
  return (
    <main id='main-content'>
      <AuthHandoffSurface
        heading='Start Again In The App'
        description='Jovie now completes mobile sign-in from the native app session. Open Jovie and start sign-in again.'
      >
        <Button asChild variant='primary' size='lg' className='mt-6 w-full'>
          <Link href={APP_ROUTES.DOWNLOAD}>Open downloads</Link>
        </Button>
      </AuthHandoffSurface>
    </main>
  );
}
