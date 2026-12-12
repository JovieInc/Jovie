import { z } from 'zod';

export const CHAT_MARKDOC_TAGS = {
  entity: {
    attributes: z
      .object({
        kind: z.enum(['release', 'event', 'profile']),
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
      })
      .strict(),
    renderer: 'entity',
    exampleAttributes: 'kind="release" id="release_id"',
  },
} as const;
