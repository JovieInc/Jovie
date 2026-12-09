export function hasMerchDesignPreview(
  design: unknown
): design is { status: 'ready'; preview_url: string } {
  return (
    typeof design === 'object' &&
    design !== null &&
    'status' in design &&
    design.status === 'ready' &&
    'preview_url' in design &&
    typeof design.preview_url === 'string' &&
    design.preview_url.trim().length > 0
  );
}
