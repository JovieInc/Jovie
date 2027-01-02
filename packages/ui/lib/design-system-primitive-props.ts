import type {
  ButtonSizeInput,
  ButtonVariantInput,
} from '../atoms/button-contract';
import type { DesignSystemClassInput } from './design-system-compile-time';

type UnknownPrimitiveMessage<
  Label extends string,
  Allowed extends string,
  T extends string,
> = T extends Allowed ? T : `${Label} must be a canonical variant; got "${T}"`;

/** Wide `string` from expressions stays allowed; string literals must be in the union. */
export type DesignSystemPrimitiveVariant<
  T extends string | null | undefined,
  Allowed extends string | null,
  Label extends string,
> = T extends string
  ? string extends T
    ? Allowed
    : UnknownPrimitiveMessage<Label, Allowed & string, T>
  : T;

export type DesignSystemPrimitiveClassName<TClass extends string | undefined> =
  DesignSystemClassInput<TClass>;

export type ButtonPrimitiveClassName<TClass extends string | undefined> =
  DesignSystemPrimitiveClassName<TClass>;

export type ButtonPrimitiveVariantProp<T extends string | null | undefined> =
  DesignSystemPrimitiveVariant<T, ButtonVariantInput, 'Button variant'>;

export type ButtonPrimitiveSizeProp<T extends string | null | undefined> =
  DesignSystemPrimitiveVariant<T, ButtonSizeInput, 'Button size'>;
