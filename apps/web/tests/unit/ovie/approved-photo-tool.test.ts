import { expect, it, vi } from 'vitest';

const photos = vi.hoisted(() => ({
  owner: vi.fn(),
  list: vi.fn(),
}));

vi.mock('@/lib/mobile/photos/approved-read', () => ({
  activePhotoOwner: photos.owner,
  readApprovedPhotoPage: photos.list,
}));

import { isOvieWriteTool } from '@/lib/ovie/mcp/authorize';
import { handleOvieMcpRequest } from '@/lib/ovie/mcp/handler';
import { MemoryOperatingStore } from '@/lib/ovie/mcp/store';

const founder = {
  authenticated: true,
  isAdmin: true,
  subject: 'founder-id',
  scopes: ['ovie:read'] as const,
};

const store = new MemoryOperatingStore();
const call = (principal: typeof founder, args: unknown) =>
  handleOvieMcpRequest({
    body: {
      jsonrpc: '2.0',
      id: 'photos',
      method: 'tools/call',
      params: { name: 'list_approved_photos', arguments: args },
    },
    principal,
    store,
  });

it('serves the approved photo pool through the founder read scope', async () => {
  const args = { includeLinks: true };
  expect((await call({ ...founder, authenticated: false }, args)).status).toBe(
    401
  );
  expect((await call({ ...founder, isAdmin: false }, args)).status).toBe(403);
  expect(photos.list).not.toHaveBeenCalled();

  const owner = { userId: founder.subject, profileId: 'private-profile' };
  photos.owner.mockResolvedValue(owner);
  photos.list.mockResolvedValue({
    photos: [{ assetId: 'approved' }],
    nextCursor: null,
  });
  const result = await call(founder, args);
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({
    result: { structuredContent: { photos: [{ assetId: 'approved' }] } },
  });
  expect(photos.owner).toHaveBeenCalledWith(founder.subject);
  expect(photos.list).toHaveBeenCalledWith(owner, args);
  expect(isOvieWriteTool('list_approved_photos')).toBe(false);

  photos.owner.mockResolvedValue(null);
  expect((await call(founder, {})).status).toBe(403);
  expect(
    (await call(founder, { profileId: 'another-creator' })).body
  ).toMatchObject({
    error: { code: -32602, message: 'invalid approved photo list request' },
  });
});
