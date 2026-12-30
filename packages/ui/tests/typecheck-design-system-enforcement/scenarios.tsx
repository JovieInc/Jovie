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

// @ts-expect-error design-system compile: arbitrary Tailwind
designSystemStyle('bg-[#ff0000]');

export function RejectArbitrarySpacing() {
  // @ts-expect-error design-system compile: arbitrary Tailwind
  return <Button className='p-[13px]' />;
}

export function RejectUnknownButtonVariant() {
  // @ts-expect-error Button variant must be canonical
  return <Button variant='notARealVariant' />;
}

export function RejectHexBadgeClass() {
  // @ts-expect-error design-system compile: arbitrary Tailwind
  return <Badge className='text-[#ffffff]' />;
}
