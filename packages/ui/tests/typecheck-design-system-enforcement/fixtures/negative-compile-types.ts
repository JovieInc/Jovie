/**
 * Compile-time-only negatives (fixtures — excluded from production design audits).
 */

import type { DesignSystemClassInput } from '../../../lib/design-system-compile-time';
import type {
  ButtonPrimitiveClassName,
  ButtonPrimitiveVariantProp,
} from '../../../lib/design-system-primitive-props';

type MustBeNever<T extends never> = T;

type _RejectArbitrarySpacing =
  // @ts-expect-error design-system compile: arbitrary Tailwind
  MustBeNever<ButtonPrimitiveClassName<'p-[13px]'>>;

type _RejectUnknownButtonVariant =
  // @ts-expect-error Button variant must be canonical
  MustBeNever<ButtonPrimitiveVariantProp<'notARealVariant'>>;

type _RejectHexBadgeClass =
  // @ts-expect-error design-system compile: raw hex
  MustBeNever<DesignSystemClassInput<'text-[#ffffff]'>>;

type _RejectHexDesignSystemStyle =
  // @ts-expect-error design-system compile: raw hex
  MustBeNever<DesignSystemClassInput<'bg-[#ff0000]'>>;

export const compileTimeNegativeTypes = true;
