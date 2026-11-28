import { vi } from 'vitest';

/** Stands in for the composer in tests whose graphic is not a real image. */
export const renderFashionPrint = vi.fn(async (input: { layout: string }) => ({
  png: Buffer.from('composed-print'),
  plan: { layout: input.layout },
}));
