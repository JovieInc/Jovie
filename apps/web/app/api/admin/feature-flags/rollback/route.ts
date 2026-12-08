import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/middleware';

export const runtime = 'nodejs';

export async function POST(_request: Request) {
  const authError = await requireAdmin({ session: 'fresh' });
  if (authError) return authError;

  return NextResponse.json(
    { error: 'Runtime feature flag changes are retired.' },
    { status: 410 }
  );
}
