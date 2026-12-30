/**
 * Compile-time-only negatives (fixtures — excluded from production design audits).
 */

import type { DesignSystemClassInput } from '../../../lib/design-system-compile-time';
import type {
  ButtonPrimitiveClassName,
  ButtonPrimitiveVariantProp,
} from '../../../lib/design-system-primitive-props';

// @ts-expect-error design-system compile: arbitrary Tailwind
const _rejectArbitrarySpacing: ButtonPrimitiveClassName<'p-[13px]'> =
  'p-[13px]';

// @ts-expect-error Button variant must be canonical
const _rejectUnknownButtonVariant: ButtonPrimitiveVariantProp<'notARealVariant'> =
  'notARealVariant';

// @ts-expect-error design-system compile: raw hex
const _rejectHexBadgeClass: DesignSystemClassInput<'text-[#ffffff]'> =
  'text-[#ffffff]';

// @ts-expect-error design-system compile: raw hex
const _rejectHexDesignSystemStyle: DesignSystemClassInput<'bg-[#ff0000]'> =
  'bg-[#ff0000]';

export const compileTimeNegativeTypes = true;
