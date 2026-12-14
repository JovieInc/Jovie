# Figma MCP — optional bridge only (not design SoT)

> **Not operational design authority.** `DESIGN.md` governs: ship **invariants
> → code**; **Pen is optional** reps and parity when locked
> (`docs/design-system/pen-bindings.json`). **Code owns tokens + behavior**;
> **Figma** is supporting only (token variables, Code Connect, bridge). Paper
> and this Figma MCP guide are scratch/bridge only.
> Use this file for Code Connect / import-export when Tim’s plan allows it.
> It must never override `DESIGN.md`, `scripts/design-authority-guard.mjs`,
> current source registries, `.claude/rules/pen.md`, or the Pen/source identity
> boundary.

---

## 1. Token Definitions

### Token File Locations

| File | Lines | Purpose |
|------|-------|---------|
| `apps/web/styles/design-system.css` | 903 | Core CSS custom properties — colors, typography, spacing, shadows, transitions |
| `apps/web/styles/linear-tokens.css` | 365 | Linear-extracted marketing page tokens |
| `apps/web/app/globals.css` | 1287 | Tailwind v4 `@theme` registration + component base styles |
| `apps/web/tailwind.config.js` | 213 | Tailwind v4 theme extensions |
| `apps/web/postcss.config.js` | 23 | `@tailwindcss/postcss` + autoprefixer |

### Token Format & Naming

All tokens are CSS custom properties. **OKLCH color space** for perceptual uniformity.

**Naming convention:**

```css
--color-{category}-{subcategory}
--linear-{element}-{property}
--{scale}-{level}
```

**Category prefixes:**
- `--color-bg-*` — Background surfaces
- `--color-text-*-token` — Text hierarchy
- `--color-border-*` — Border colors
- `--color-btn-*` — Button colors
- `--color-brand-*` — Platform brands (Spotify, Apple, YouTube, etc.)
- `--color-success/error/warning/info` — Semantic status
- `--color-accent-*` — Primary brand accent
- `--color-interactive-*` — Hover/active states
- `--color-badge-*` — Badge/tag styling
- `--color-skeleton-*` — Loading states

### Token Registration Pipeline

```text
design-system.css (:root vars) → globals.css (@theme blocks) → Tailwind utilities
```

**Critical**: A CSS var in `:root` does NOT generate Tailwind utilities unless also added to `@theme` or `@theme inline` in globals.css.

---

## 2. Values live in one place

This file used to copy color, type, spacing, radius, shadow and motion tables
from Linear. Those copies drifted from the shipped tokens and are removed. Read
values from their one home instead:

- Color hexes: `apps/web/design/ziawi-color-sot.json`; rules in
  [`docs/design-system/DETAILS.md` Color System](../docs/design-system/DETAILS.md#color-system).
- Type, spacing, radius, shadows, motion and component sizes:
  [`docs/design-system/DETAILS.md`](../docs/design-system/DETAILS.md), with
  live values in `apps/web/styles/generated/design-tokens.css`.
- Founder look rules: [`canon/TRUTH.md`](../canon/TRUTH.md#how-we-look).

The one-home rule is enforced by `scripts/anti-slop/design-rule-homes.mjs`.

## 3. Component Library

### Architecture: Atomic Design

```text
packages/ui/atoms/              # 68 shared primitive components (@jovie/ui)
apps/web/components/
├── atoms/                      # 106 app-specific atoms (extend @jovie/ui)
├── molecules/                  # 67 composite components
├── organisms/                  # 78 complex features
├── home/                       # 68 homepage sections
├── dashboard/                  # 21 dashboard subdirs
├── profile/                    # 33 profile subdirs
└── admin/                      # 39 admin subdirs
```

### Variant System: CVA (Class Variance Authority)

All components use `cva()` for variants and `cn()` (clsx + tailwind-merge) for
merging. Copy variant classes from the owning component (for example
`packages/ui/atoms/button.tsx`), never from an example here.

### Component Props Pattern

```tsx
interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;      // Radix Slot for render flexibility
  loading?: boolean;      // Loading spinner state
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, loading, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp className={cn(buttonVariants({ variant, size }), className)} ref={ref} {...props} />;
  }
);
```

### Export Patterns

```tsx
// Barrel import from @jovie/ui
import { Button, Badge, Input, Card } from '@jovie/ui';

// Per-file import (for tree-shaking)
import { Button } from '@jovie/ui/atoms/button';

// App-level wrapper
import { CTAButton } from '@/components/atoms/CTAButton';

// Type-only export
import type { ButtonProps, BadgeProps } from '@jovie/ui';
```

### Storybook

- **Location:** `apps/web/.storybook/`
- **Framework:** `@storybook/nextjs-vite`
- **Stories glob:** `apps/web/components/**/*.stories.tsx`
- **Addons:** a11y, docs, vitest, Chromatic

---

## 4. Frameworks & Libraries

| Category | Technology | Version |
|----------|-----------|---------|
| **Framework** | Next.js (App Router) | 16.1.5 |
| **React** | React 19 (Server Components + Compiler) | 19.2.4 |
| **Language** | TypeScript (strict mode) | ^5.x |
| **Styling** | Tailwind CSS v4 + PostCSS | ^4.1.18 |
| **Variants** | class-variance-authority | ^0.7.1 |
| **Class Merge** | clsx + tailwind-merge | 2.1.1 / 3.4.1 |
| **Primitives** | Radix UI (20+ packages) | latest |
| **Animation** | Motion (Framer Motion fork) | ^12.23.26 |
| **Data** | TanStack Query v5 | ^5.90.20 |
| **Tables** | TanStack Table v8 | ^8.21.3 |
| **Charts** | Recharts | 3.6.0 |
| **Forms** | react-hook-form + zod v4 | 7.71.1 / ^4.3.5 |
| **Auth** | Clerk | 6.36.7 |
| **Build** | Turbo + Turbopack (dev) / Webpack (prod) | 2.8.8 |
| **Monorepo** | pnpm workspaces | 9.15.4 |
| **Node** | v24.x (required) | 24.x |
| **Testing** | Vitest + Playwright + Storybook | latest |
| **Linting** | Biome + ESLint | ^2.3.11 / ^10.x |

---

## 5. Asset Management

### Image Optimization (next.config.js)

```javascript
{
  formats: ['image/avif', 'image/webp'],
  qualities: [25, 50, 75, 85, 100],
  deviceSizes: [640, 750, 828, 1080, 1200],
  imageSizes: [64, 96, 128, 256, 384, 400],
  minimumCacheTTL: 31536000,  // 1 year
  dangerouslyAllowSVG: true,
}
```

### Remote Image Domains

| Source | Domain | Usage |
|--------|--------|-------|
| Spotify | `i.scdn.co` | Album art |
| Cloudinary | `res.cloudinary.com` | User uploads |
| Clerk | `images.clerk.dev`, `img.clerk.com` | User avatars |
| Vercel Blob | `*.blob.vercel-storage.com` | File storage |
| Apple Music | `*.mzstatic.com` | Album metadata |

### Static Assets

```text
apps/web/public/
├── brand/          # Logo variants (Icon, Wordmark, Black, White, Alt)
├── images/
│   ├── avatars/    # Artist profiles (SVG)
│   └── tipping/    # Monetization assets
├── og/             # Open Graph images
└── favicon.*       # SVG, ICO, PNG (16-512px)
```

---

## 6. Icon System

### Primary: lucide-react v0.562.0

900+ SVG icons, tree-shakeable, TypeScript-typed.

```tsx
// Direct import (most common)
import { BadgeCheck, Link2, Search, ArrowLeft, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// Via Icon wrapper component (registry-based)
import { Icon } from '@/components/atoms/Icon';
<Icon name="chevron-right" className="h-4 w-4" />
```

**Standard sizes:** `h-4 w-4` (16px default), `h-3.5 w-3.5` (14px small), `h-5 w-5` (20px medium)

### Platform Logos: SocialIcon

```tsx
import { SocialIcon } from '@/components/atoms/SocialIcon';
<SocialIcon platform="spotify" className="h-4 w-4" />
// 25+ platforms: Spotify, Apple Music, Instagram, TikTok, YouTube, etc.
```

### Bundle Optimization

- Dedicated `icons` webpack chunk (max 180KB)
- Tree-shaking via `optimizePackageImports` in next.config.js

---

## 7. Styling Approach

### Methodology: Tailwind CSS v4, utility-first

- **No CSS Modules, no Styled Components**
- Mobile-first responsive: default → `sm:` → `md:` → `lg:` → `xl:` → `2xl:`
- Dark mode: `class` strategy via `next-themes` (`.dark` on `<html>`)
- Class merging: `cn()` from `@/lib/utils` (clsx + tailwind-merge)

### Breakpoints

| Prefix | Min Width |
|--------|-----------|
| (none) | 0px |
| `sm:` | 640px |
| `md:` | 768px |
| `lg:` | 1024px |
| `xl:` | 1280px |
| `2xl:` | 1536px |

### Responsive Pattern

```tsx
<section className="px-5 sm:px-6 lg:px-[77px]">
  <div className="grid-cols-1 md:grid-cols-[1fr_auto] md:gap-16 lg:gap-20">
    <div>Content</div>
    <div className="hidden md:flex">Desktop sidebar</div>
  </div>
</section>
```

---

## 8. Project Structure

```text
/ (monorepo root)
├── apps/
│   ├── web/                   # Main Next.js 16 app
│   │   ├── app/               # App Router pages + layouts
│   │   ├── components/        # Atomic design hierarchy
│   │   ├── styles/            # Design tokens CSS
│   │   ├── lib/               # Utilities, queries, hooks
│   │   ├── public/            # Static assets
│   │   └── .storybook/        # Component docs
│   └── should-i-make/         # Secondary app
├── packages/
│   └── ui/                    # @jovie/ui shared components
│       ├── atoms/             # 68 primitive components
│       ├── lib/               # cn(), dropdown-styles, overlay-styles
│       └── theme/             # Theme configuration
├── CLAUDE.md                  # AI agent instructions
├── AGENTS.md                  # Full engineering guidelines
├── turbo.json                 # Turbo task config
└── pnpm-workspace.yaml        # Workspace config
```

---

## 9. Optional Figma→code bridge (never SoT)

### Mapping Rules

| Figma Property | Codebase Equivalent |
|----------------|-------------------|
| Fill color | `bg-{surface-token}` or `bg-{semantic-token}` |
| Text color | `text-{primary/secondary/tertiary/quaternary}-token` |
| Stroke | `border-{subtle/default/strong}` |
| Drop shadow | `shadow-{sm/md/lg/xl/card/card-elevated}` |
| Corner radius | `rounded-{xs/sm/md/DEFAULT/lg/xl/2xl/3xl}` |
| Font size | `text-{2xs/xs/app/sm/base/lg/xl/2xl/3xl/4xl/5xl}` |
| Font weight | `font-{normal/medium/semibold/bold}` |
| Spacing | `p-{1-24}`, `gap-{1-24}`, `m-{1-24}` |
| Icon | `import { IconName } from 'lucide-react'` |
| Opacity fill | `bg-white/[0.05]` or `bg-black/[0.08]` |

### Implementation Checklist

1. **Check existing components first** — `@jovie/ui` atoms, then app-level atoms
2. **Map to design tokens** — never hardcode colors, always use CSS vars
3. **Use CVA for variants** — extend existing variant definitions when possible
4. **Mobile-first responsive** — start with mobile, add breakpoint prefixes
5. **Accessibility** — `aria-*` attrs, reduced motion, contrast scaling
6. **Use `cn()`** for conditional class merging
7. **Use the app type scale** — `text-app` is the default UI size (value in `docs/design-system/DETAILS.md`)

### Component Reuse Reference

```text
@jovie/ui atoms:  button, badge, input, card, dialog, dropdown-menu, select,
                  tabs, tooltip, checkbox, switch, separator, avatar,
                  skeleton, progress, slider, toggle, popover, sheet,
                  scroll-area, radio-group, textarea, label, alert

App atoms:        CTAButton, Icon, SocialIcon, FormField, SearchInput,
                  Badge (wrapper), SwipeToReveal

Molecules:        DataCard, FormField, StatsRow, ActionMenu, Avatar,
                  BaseSidebar, SidebarLinkRow, DrawerSection
```
