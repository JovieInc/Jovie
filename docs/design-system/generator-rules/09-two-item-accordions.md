# 09 — Two-item accordions

**CI:** `layout-stability-policy` · `mounted-home-faq-system-b-style-guard`  
**Primitive:** `ClientFaqAccordion` · bounded disclosure (`hidden={!isOpen}`)

## Do this

For exactly-two-section disclosure, use the canonical accordion: one trigger per
section, collapsed content has **no layout footprint**.

```tsx
<ClientFaqAccordion items={twoItems} data-layout-contract="bounded-local-disclosure" />
```

## Don't do this

- `grid-rows-[0fr_1fr]` hacks that shift siblings when closed.
- Accordion panels that stay in flow while “closed”.

## CI check

- `apps/web/tests/unit/design-system/layout-stability-policy.test.ts`
- `apps/web/tests/unit/home/mounted-home-faq-system-b-style-guard.test.ts`