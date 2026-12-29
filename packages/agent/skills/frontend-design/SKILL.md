---
name: frontend-design
description: >-
  Craft product-specific visual interfaces covering visual direction, 2-pass planning
  and anti-slop critique, typographic hierarchy, semantic color systems, spatial composition,
  interaction states, purposeful motion, and interface microcopy. Use when creating new UI
  pages/components, redesigning interfaces, or visually polishing UI from requirements.
  Do not use for responsive overflow debugging (use responsive-design), code-only UI critiques
  (use ui-review), WCAG ARIA audits (use accessibility), or backend work.
license: MIT
category: frontend
version: 2.0.0
metadata:
  author: fecode
---

## When to use

- creating new UI pages, views, or components
- redesigning or visually polishing existing interfaces
- implementing UI from product requirements or a design brief
- establishing typography, color tokens, spatial hierarchy, or interaction states

## When not to use

- pure backend, API, or database schema work
- reviewing an existing interface without editing code (use `ui-review`)
- diagnosing broken runtime, state, or CSS bugs (use `frontend-debugging`)
- debugging responsive breakpoints or overflow (use `responsive-design`)
- writing unit or E2E tests unrelated to UI visual craft (use `frontend-testing`)

## Instructions

- **Existing products vs. new interfaces**: When modifying an existing product, the existing design system is absolute law—inspect existing tokens, CSS custom properties, `@theme` blocks, radius/shadow scales, and primitive components (`read_file`, `search_files`) first, and match them invisibly without changing the product's palette or style unless asked to redesign.
- **Pass 1 — Compact design plan (new views or redesigns)**: Before writing markup or CSS, lock four anchors: (1) primary user and single first-screen task, (2) 4–6 named semantic color tokens (background, surface, elevated surface, ink, muted ink, 1–2 disciplined accents), (3) at most two typefaces (display for personality, body optimized at 55–75ch measure and 1.5–1.7 line-height, tight 1.1–1.3 heading leading), and (4) one memorable primary focal element with quiet supporting chrome.
- **Pass 2 — Anti-slop critique before coding**: Review the Pass 1 plan against common AI-template defaults; revise immediately if any appear without an explicit product requirement.
- **Spatial composition and hierarchy**: Use a consistent 4px/8px spacing rhythm, establish clear scale and weight contrast across display/heading/body/label roles, and use proximity and whitespace before reaching for borders or nested cards. Prefer CSS Grid for 2D structure and Flexbox for 1D flow over absolute positioning.
- **Component reuse**: Search for existing UI primitives (`Button`, `Card`, `Input`, `Dialog`) before creating new ones; compose existing variants instead of adding parallel `PrimaryButton` duplicates.
- **Complete interactive states**: Design `hover`, `focus-visible`, `active`, `disabled`, `loading`, `error`, and `empty` states (plus `selected`/`checked` where relevant) for every interactive control.
- **Purposeful motion**: Favor one orchestrated entrance or state-reinforcing transition (150–300ms ease-out enter, ease-in exit; 300–500ms for dialogs/pages) over scattered decorative animations, and always honor `prefers-reduced-motion`.
- **Copy as interface**: Write labels and CTAs from the user's mental model in sentence case ("Save changes" not "Submit"; "Notifications" not "Webhook config"). Make error states explain what happened and how to fix it, make empty states invite the next concrete action, and design for realistic content lengths and text expansion.

## Rules

- **Chanel's restraint rule**: Before finishing any layout, inspect it and remove one unnecessary decorative border, divider, badge, or container that does not encode meaning.
- **Single-accent discipline**: Reserve primary accent color for key actions and status; limit interfaces to 1–2 accents alongside neutral surfaces (in dark mode, use elevated gray depth rather than pure `#000` flat layers).
- **Delegate specialized mechanics cleanly**: Apply `responsive-design` rules for viewport reflow/overflow and `accessibility` rules for WCAG AA contrast, keyboard operability, and ARIA semantics rather than reinventing ad-hoc rules.
- **Content realism**: Never size fixed-width containers tightly to short placeholder strings; define truncation (`ellipsis` / `line-clamp`) or wrapping behavior explicitly for long titles and names.

## Workflow

1. Understand the target user, primary task, and whether the surface extends an existing design system or starts fresh.
2. Inspect existing design tokens, stylesheets, and shared UI primitives in the project before authoring code.
3. For new UI or redesigns, execute Pass 1 (compact design plan) and Pass 2 (anti-slop critique) before implementing markup and styles.
4. Implement semantic HTML, visual hierarchy, spacing rhythm, and all interactive/loading/error/empty states.
5. Apply Chanel's restraint check, delegate responsive/a11y verification, and run project typecheck/lint/build checks (plus browser inspection when available).

## Anti-Patterns

- **2025–2026 AI-slop palette and chrome clichés**: Defaulting to warm cream + terracotta, near-black + single acid accent, tracked-out ALL-CAPS eyebrow labels above every heading, middle-dot metadata (`A · B · C`), `WORD — fragment` labels, monospace fonts on non-technical copy, gratuitous `→` arrows on buttons, or single-word colored/italic headline accents without brand intent.
- **Container and card sprawl**: Wrapping every section in uniform rounded cards inside cards, adding decorative glassmorphism/blobs/particles without hierarchy value, or stamping `01 / 02 / 03` badges on non-sequential items.
- **Design-system drift**: Introducing arbitrary hex values, incompatible border radii, or mismatched spacing density into an existing product.
- **Hover-only completeness**: Shipping controls where `focus-visible`, `disabled`, `loading`, `error`, or `empty` states are unstyled or missing.
- **Decorative motion**: Auto-playing animations or bouncy effects that delay user tasks or ignore `prefers-reduced-motion`.

## Examples

### Focused Hierarchy vs. Card-Grid Clutter

Bad:
```text
Create a dashboard of 12 identical rounded metric cards with gradients and decorative icons.
```

Better:
```text
Lead with the single actionable decision metric at top-left, group secondary trends in a quiet borderless alignment grid, and style only the primary CTA with the accent color.
```

### Extending an Existing Design System

Bad:
```tsx
// Existing app uses neutral-100 surfaces and rounded-md
<section className="rounded-3xl bg-gradient-to-br from-violet-500/10 to-fuchsia-500/10 backdrop-blur-md">
```

Better:
```tsx
// Inspect existing Card primitive and match its radius, surface token, and padding scale
<Card className="p-6">...</Card>
```

## References
- Visual Directions: references/visual-directions.md (Palette, typography, and layout recipes across product aesthetics; pair with `browser-verification` after implementing UI)
