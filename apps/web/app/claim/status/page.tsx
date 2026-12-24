import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getOptionalAuth } from '@/lib/auth/cached';
import { readArtistProof } from '@/lib/claim/artist-proof.server';
import { getProofCodeAction, sendProofAction } from './actions';
import { ClaimStatusScreen } from './ClaimStatusScreen';
import { claimStatusSignInHref, parseClaimStatusError } from './claim-status';

export const metadata: Metadata = {
  title: "Confirm it's you",
  description: 'Prove an artist profile is yours and see where your claim is.',
  robots: { index: false, follow: false },
};

export default async function ClaimStatusPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const { userId } = await getOptionalAuth();
  if (!userId) redirect(claimStatusSignInHref());
  const [proof, query] = await Promise.all([
    readArtistProof(userId),
    searchParams,
  ]);
  return (
    <ClaimStatusScreen
      proof={proof}
      now={new Date()}
      error={parseClaimStatusError(query.e)}
      getCodeAction={getProofCodeAction}
      sendProofAction={sendProofAction}
    />
  );
}
