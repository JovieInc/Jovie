import '@/components/marketing/artist-profile/ShellCtaButton.css';
import { APP_ROUTES } from '@/constants/routes';
import { AuthLayout } from '@/features/auth';
import { FORM_LAYOUT } from '@/lib/auth/constants';

export const runtime = 'nodejs';

export default function UserCreationFailedPage() {
  return (
    <main id='main-content'>
      <AuthLayout
        formTitle="Your account isn't ready"
        showFooterPrompt={false}
        showLogoutButton={false}
      >
        <div className='flex w-full flex-col items-center gap-4 text-center'>
          <p className={FORM_LAYOUT.hint}>Nothing you typed is lost</p>
          {/* A document navigation reruns the account gate with the current session. */}
          <a
            href={APP_ROUTES.DASHBOARD}
            className='ap-shell-cta ap-shell-cta--primary-on-dark flex h-11 w-full items-center justify-center rounded-lg text-sm font-medium'
          >
            Try Again
          </a>
          <a
            className='text-sm text-secondary-token hover:underline'
            href='mailto:support@jov.ie'
          >
            Get Help
          </a>
        </div>
      </AuthLayout>
    </main>
  );
}
