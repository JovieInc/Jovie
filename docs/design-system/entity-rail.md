# One right rail

A person reviewing a table can inspect an item without losing their row, focus or scroll position. The same content opens in a sheet below the large breakpoint. Escape and the visible Close button return to the opener. When selection changes, keep the active tab if it exists on the new item.

## Add a kind

Add the kind to `EntityRailEntityType` and its definition to `ENTITY_RAIL_ENTITY_TABLE` in [entityRailConfig.ts](../../apps/web/components/molecules/drawer/entityRailConfig.ts). Pass the resulting data to `EntityRail`. Import the kind's existing row action builder. Use its result for the row, header and context menu. A next step refers to one action by ID. For a document, declare `opensAs: 'page'` and use its page route. Only pictures and an exceptional custom section can contain JSX.

```ts
type Show = {
  venue: string;
  city: string;
  date: string;
  tickets?: number;
  notes: string;
};
const show = defineEntityRail<Show>()(item => ({
  identity: { title: item.venue },
  keyValues: [
    { label: 'Date', value: item.date },
    { label: 'City', value: item.city },
    { label: 'Tickets', value: item.tickets },
  ],
  tabs: [{
    id: 'details',
    label: 'Details',
    sections: [{ kind: 'text', text: item.notes }],
  }],
}));
```

## Layout for web and iPhone

The desktop width is 360. Use the available sheet width on a phone. Inset content by 20. Read the measurements below in logical units at default text size. Enlarge fixed zones equally across kinds when text grows.

| Top | Height | Contents |
| ---: | ---: | --- |
| 20 | 56 | Picture with radius 10, circular for people. Title 15 semibold on 20, then who and state, then quiet facts, both 12 on 18. |
| 98 | 48 | One to three equal columns. Center a 21 semibold tabular value on a 26 line, then a 4 gap and an 11.5 tertiary label on an 18 line. |
| 166 | 36 | One address and Copy Link, a shared value or a linked item. Use a full round surface 2 for the address. |
| 218 | 36 | Up to four tabs on one frosted track. One tab starts its content here without a bar. |
| 254 | remaining | Only tab content scrolls. A next step, if present, stays at bottom right in a 32 high primary button. |

Only identity is required. Preserve all three upper zones even when empty. Show measured numbers first, including zero. Omit missing measurements. Use facts such as Due, Priority and Time for tasks, Length, Version and Size for files. Shorten large numbers to 12.4K. Truncate each line visually while keeping its full accessible value and hover title. Keep header actions visible on hover, focus and touch. Slide the active pill for 150 ms ease-out. Respect reduced motion, reduced transparency and high contrast.

Hide empty tabs and sections. Use properties, rows, text, activity, comments, media or custom sections. Properties are 34 high with a quiet left label and a right value. Rows are 48 high with a 32 icon. Use spacing without cards, dividers or accordions. Editors support text, dates, choices, switches and chips. Avoid repeating identity or key values in Details.

Visibility comes first in Details for a linked page. Use the public page eligibility check, including its scheduled opening date. Clicking the value opens the choice menu when authorized. Keep the address unchanged. Preserve confirmation and permission checks. On failure keep the live value visible. Never identify an anonymous visitor.

## States and checks

Show skeletons in the same zones during loading. Distinguish no selection, a plan lock, a failed load with Try Again, and “Not shared by this fan”. Keep a failed section's heading, “They didn't load” and Try Again. A useful empty source section can offer “Shows once people visit” with Copy Link. Show saving progress and retain the draft on failure. Offer “Didn't save. It's still here.” with Save Again, or “Changed on another device” with Keep Mine.

Run `node scripts/invariants/entity-rail-ratchet.mjs` and the Storybook geometry spec. The registry supplies the complete list of kinds. Reduce the baseline with `--write` as legacy panels disappear. After JOV-3675 lands, record incompatible requests in the issue before changing the contract.
