import { describe, expect, expectTypeOf, it } from 'vitest';

import type { ButtonProps } from '../atoms/button';
import type { ButtonPrimitiveClassName } from '../lib/design-system-primitive-props';
import {
  type DesignSystemClassLiteral,
  designSystemStyle,
  validateDesignClassLiteral,
} from './design-system-compile-time';

describe('design-system compile-time guards', () => {
  it('accepts approved semantic classes at runtime', () => {
    expect(designSystemStyle('text-primary-token')).toBe('text-primary-token');
    expect(validateDesignClassLiteral('mt-2 w-full').ok).toBe(true);
  });

  it('rejects off-brand literals at runtime', () => {
    expect(validateDesignClassLiteral('bg-[#ff0000]').ok).toBe(false);
    expect(() => designSystemStyle('p-[13px]' as 'p-2')).toThrow();
  });

  it('type-checks approved literals', () => {
    type Approved = DesignSystemClassLiteral<'text-primary-token'>;
    expectTypeOf<Approved>().toEqualTypeOf<'text-primary-token'>();
  });

  it('rejects raw hex at the type level', () => {
    type Rejected = DesignSystemClassLiteral<'text-[#ffffff]'>;
    expectTypeOf<Rejected>().toBeString();
    expectTypeOf<Rejected>().not.toEqualTypeOf<'text-[#ffffff]'>();
  });

  it('rejects arbitrary tailwind at the type level', () => {
    type Rejected = DesignSystemClassLiteral<'p-[13px]'>;
    expectTypeOf<Rejected>().not.toEqualTypeOf<'p-[13px]'>();
  });

  it('rejects unknown Button variants for string literals', () => {
    type BadVariant = ButtonProps<'notARealVariant'>['variant'];
    expectTypeOf<BadVariant>().not.toEqualTypeOf<'notARealVariant'>();
  });

  it('rejects arbitrary spacing classes on primitive className literals', () => {
    type BadClass = ButtonPrimitiveClassName<'p-[13px]'>;
    expectTypeOf<BadClass>().not.toEqualTypeOf<'p-[13px]'>();
  });

  it('accepts approved layout classes on primitive className literals', () => {
    type GoodClass = ButtonPrimitiveClassName<'w-full'>;
    expectTypeOf<GoodClass>().toEqualTypeOf<'w-full'>();
    type Multi = ButtonPrimitiveClassName<'mt-6 w-full'>;
    expectTypeOf<Multi>().toEqualTypeOf<'mt-6 w-full'>();
  });

  it('accepts canonical Button variants', () => {
    type GoodVariant = ButtonProps<'primary', 'md'>['variant'];
    expectTypeOf<GoodVariant>().toEqualTypeOf<'primary' | undefined>();
  });
});
