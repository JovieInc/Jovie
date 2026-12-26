import { notFound } from 'next/navigation';
import { routeDoor } from '@/lib/availability/doors';
import { requireDoor } from '@/lib/availability/server';

/**
 * Any unknown `/app/...` address. Without this route Next falls back to the
 * public 404, which shows a signed-in person the marketing header and "Log in".
 * It is registered as a door like every new route, but has no body to certify:
 * hidden or not, it ends in the shell's not-found state.
 */
export default async function MissingAppPage() {
  await requireDoor(routeDoor('/app/[...missing]'));
  notFound();
}
