'use client';

import { Button } from '@jovie/ui';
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
    <Button
      type='button'
      variant='frosted-outline'
      size='marketing'
      data-testid={testId}
      onClick={() => void handleCopy()}
    >
      {visibleLabel}
    </Button>
  );
}
