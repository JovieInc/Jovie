export function WebsiteCheckStatus({
  publishedAt,
}: {
  readonly publishedAt: string | null;
}) {
  return (
    <p className='text-xs text-secondary-token'>
      Website checks · PhishDestroy (MIT) ·{' '}
      {publishedAt
        ? `List published ${publishedAt}`
        : 'New links stay private. Refresh to retry the check.'}
    </p>
  );
}
