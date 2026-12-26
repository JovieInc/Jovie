import { getNotFoundCopy } from '@/lib/routing/not-found-copy';
import { AppNotFoundStateLazy } from './AppNotFoundStateLazy';

/**
 * App 404 for routes outside the shell (for example Money). Nothing around it
 * owns the height, so it fills the viewport to stay centered.
 */
export default function AppNotFound() {
  return (
    <main className='flex min-h-dvh'>
      <AppNotFoundStateLazy {...getNotFoundCopy('generic')} />
    </main>
  );
}
