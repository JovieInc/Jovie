// Mock for @/lib/claim/artist-proof.server in Storybook. The real module opens
// the database and draws codes with node:crypto, which the browser build
// externalizes, so importing it blanked every story on that graph.
export async function readArtistProof(): Promise<null> {
  return null;
}

export async function issueArtistProofCode(): Promise<boolean> {
  return false;
}

export async function sendArtistProof(): Promise<boolean> {
  return false;
}
