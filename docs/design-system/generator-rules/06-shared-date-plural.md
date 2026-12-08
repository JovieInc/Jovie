# 06 — Shared date formatting and pluralization

**CI:** `format-relative-date` · `RelativeTimeCell` · `opportunity-inbox-time`  
**Primitive:** `@/lib/format-relative-date` · `formatRelativeCompact` · `Intl.RelativeTimeFormat` wrappers

## Do this

Import the shared formatter for relative dates and counts; use `Intl` plural rules
for “1 item” vs “N items”.

```tsx
import { relativeDate } from '@/lib/format-relative-date';

<span>{relativeDate(iso, now)}</span>
```

## Don't do this

- Copy-paste `toLocaleDateString` stacks per screen.
- Hard-code `"1 days"` or asymmetric “3d ago” vs “in 3 days” without the shared helper.

## CI check

- `apps/web/lib/format-relative-date.test.ts`
- `apps/web/components/organisms/table/cells/RelativeTimeCell.test.tsx`
- `apps/web/lib/connectors/opportunity-inbox-time.test.ts`