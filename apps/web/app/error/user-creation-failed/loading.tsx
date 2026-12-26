import { AuthPageSkeleton } from '@/features/auth';

export default function ErrorPageLoading() {
  return (
    <main id='main-content'>
      <AuthPageSkeleton
        formTitle="Your account isn't ready"
        showFooterPrompt={false}
      />
    </main>
  );
}
