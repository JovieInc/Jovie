/**
 * JSX compile-time negatives (fixtures — excluded from production design audits).
 */
import { Button } from '../../../atoms/button';

export function RejectUnknownButtonVariantJsx() {
  // @ts-expect-error Button variant must be canonical
  return <Button variant='notARealVariant' />;
}

export const compileTimeNegativeFixtures = true;
