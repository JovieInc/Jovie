'use client';

import { PlainButton } from '@jovie/ui';
import { useCallback, useState } from 'react';

export function CliCopyCommandButton({
  command,
  label = 'Copy command',
  testId = 'cli-copy-link-command',
}: Readonly<{
  command: string;
  label?: string;
  testId?: string;
}>) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(command);
      setStatus('copied');
      window.setTimeout(() => setStatus('idle'), 2000);
    } catch {
      setStatus('failed');
      window.setTimeout(() => setStatus('idle'), 2000);
    }
  }, [command]);

  const visibleLabel =
    status === 'copied'
      ? 'Copied'
      : status === 'failed'
        ? 'Copy failed'
        : label;

  return (
    <PlainButton
      type='button'
      className='focus-ring-themed rounded-full border border-subtle bg-surface-0 px-4 py-2 text-sm font-medium text-primary-token'
      data-testid={testId}
      onClick={() => void handleCopy()}
    >
      {visibleLabel}
    </PlainButton>
  );
}
