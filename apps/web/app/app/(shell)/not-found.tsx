import { getNotFoundCopy } from '@/lib/routing/not-found-copy';
import { AppNotFoundStateLazy } from '../AppNotFoundStateLazy';

/** 404 inside the app shell: the sidebar and header stay in place. */
export default function ShellNotFound() {
  return <AppNotFoundStateLazy {...getNotFoundCopy('generic')} />;
}
