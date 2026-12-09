import {
  activePhotoOwner,
  readApprovedPhotoPage,
} from '@/lib/mobile/photos/approved-read';
import { approvedPhotoRead } from '@/lib/mobile/photos/contract';
import { OvieMcpInputError } from './types';

export const approvedPhotoTool = {
  name: 'list_approved_photos',
  description:
    'List approved private photos for the authenticated creator. Request signed edit links with includeLinks. This read does not grant posting permission.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      cursor: { type: 'string', format: 'uuid' },
      includeLinks: { type: 'boolean', default: false },
    },
  },
  async call(userId: string, args: Record<string, unknown>) {
    const query = approvedPhotoRead.safeParse(args);
    if (!query.success)
      throw new OvieMcpInputError('invalid approved photo list request');
    const owner = await activePhotoOwner(userId);
    if (!owner)
      return {
        ok: false,
        status: 403,
        message: 'Creator profile required',
      } as const;
    return {
      ok: true,
      result: await readApprovedPhotoPage(owner, query.data),
    } as const;
  },
} as const;
