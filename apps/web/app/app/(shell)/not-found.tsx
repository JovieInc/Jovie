import { AppNotFoundState } from '../not-found';

/** 404 inside the app shell: the sidebar and header stay in place. */
export default function ShellNotFound() {
  return <AppNotFoundState />;
}
