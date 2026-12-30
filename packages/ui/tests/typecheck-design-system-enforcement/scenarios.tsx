/**
 * Typecheck fixtures for compile-time design-system enforcement (JOV-18482).
 */
import { Badge } from '../../atoms/badge';
import { Button } from '../../atoms/button';
import { designSystemStyle } from '../../lib/design-system-compile-time';

export function ApprovedCompileExamples() {
  return (
    <>
      <Button variant='primary' size='md' className='w-full' />
      <Badge variant='default' size='md' className='shrink-0' />
    </>
  );
}

export const approvedTokenClass = designSystemStyle('text-primary-token');

export const approvedMultiTokenClass = designSystemStyle('mt-6 w-full');
