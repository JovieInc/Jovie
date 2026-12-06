'use client';

import { getDesignStudioItem } from '@/lib/design-studio/registry';

export function DemoDesignStudioShowcase({
  itemId,
  testId,
}: Readonly<{
  itemId: string;
  testId: string;
}>) {
  const item = getDesignStudioItem(itemId);

  if (!item) {
    throw new Error(`Missing Design Studio item: ${itemId}`);
  }

  return (
    // The preview frame fills the viewport: a showcase shell is never a short strip.
    <div
      className='flex min-h-screen flex-col bg-surface-1 p-4 sm:p-6 [&>*]:flex-1'
      data-testid={testId}
    >
      {item.preview()}
    </div>
  );
}
