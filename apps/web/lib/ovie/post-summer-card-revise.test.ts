// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';
import { postCustomerVoiceReplyRevise } from './post-summer-card-revise';

describe('postCustomerVoiceReplyRevise', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts JSON to the revise-body route', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await postCustomerVoiceReplyRevise('sc_abc', 'Updated body');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/ovie/summer-cards/sc_abc/revise-body',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ text: 'Updated body' }),
      })
    );
  });
});
