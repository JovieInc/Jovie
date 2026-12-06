export const COPY_REGISTERS = [
  'jovie-marketing', // jov.ie pages, ads, launch posts
  'jovie-product-ui', // in-app labels, empty/error states, onboarding
  'jovie-transactional', // lifecycle + support email/SMS sent as Jovie
  'jovie-persona', // Jovie the character: chat, social captions
  'founder-tim', // anything sent in Tim's name
  'customer-voice', // written on behalf of a customer, in their voice
] as const;
export type CopyRegister = (typeof COPY_REGISTERS)[number];

/** Registers that speak as Jovie the company. House style applies in full. */
export const JOVIE_REGISTERS: readonly CopyRegister[] = [
  'jovie-marketing',
  'jovie-product-ui',
  'jovie-transactional',
  'jovie-persona',
];

/** Soft structural limits by register. Exceeding them warns; the judge decides. */
export const COPY_BUDGETS: Readonly<
  Record<CopyRegister, { maxSentenceWords: number; maxExclamations: number }>
> = {
  'jovie-marketing': { maxSentenceWords: 22, maxExclamations: 0 },
  'jovie-product-ui': { maxSentenceWords: 18, maxExclamations: 0 },
  'jovie-transactional': { maxSentenceWords: 24, maxExclamations: 1 },
  'jovie-persona': { maxSentenceWords: 24, maxExclamations: 1 },
  'founder-tim': { maxSentenceWords: 32, maxExclamations: 1 },
  'customer-voice': { maxSentenceWords: 40, maxExclamations: 3 },
};
