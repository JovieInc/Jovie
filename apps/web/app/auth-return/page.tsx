'use client';

import type { ElectronAuthCompleteProtocol } from '@jovie/auth-routing';
import { Button } from '@jovie/ui';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { AuthHandoffSurface } from '@/components/features/auth/AuthHandoffSurface';
import {
  buildDesktopAuthDeepLink,
  getDesktopAuthReturnProtocolForOrigin,
  sanitizeDesktopReturnRoute,
} from '@/lib/desktop/auth-return';

function AuthReturnContent() {
  const searchParams = useSearchParams();
  const [protocol, setProtocol] = useState<ElectronAuthCompleteProtocol | null>(
    null
  );

  useEffect(() => {
    if (!globalThis.location) return;
    setProtocol(
      getDesktopAuthReturnProtocolForOrigin(globalThis.location.origin)
    );
  }, []);

  const returnRoute = useMemo(
    () => sanitizeDesktopReturnRoute(searchParams.get('route')) ?? '/app',
    [searchParams]
  );
  const deepLink = useMemo(() => {
    if (!protocol) return null;
    return buildDesktopAuthDeepLink(returnRoute, protocol);
  }, [returnRoute, protocol]);

  return (
    <main id='main-content'>
      <AuthHandoffSurface
        heading='Return to Jovie'
        description='Authentication is complete. Return to Jovie.'
      >
        {deepLink ? (
          <iframe
            aria-hidden='true'
            data-testid='native-protocol-launcher'
            hidden
            src={deepLink}
            title='Jovie app launcher'
          />
        ) : null}
        {deepLink ? (
          <Button asChild variant='primary' size='lg' className='mt-6 w-full'>
            <Link href={deepLink}>Return to Jovie</Link>
          </Button>
        ) : null}
      </AuthHandoffSurface>
    </main>
  );
}

export default function AuthReturnPage() {
  return (
    <Suspense fallback={null}>
      <AuthReturnContent />
    </Suspense>
  );
}
