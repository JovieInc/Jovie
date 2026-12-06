import { readBoundedRequestText } from '../../lib/bounded-request-text.ts';
import { HubError } from './core.ts';

export async function readRequestText(
  request: Request,
  maxBytes: number
): Promise<string> {
  const body = await readBoundedRequestText(request, maxBytes);
  if (body === null) throw new HubError(413, 'body_too_large');
  return body;
}
