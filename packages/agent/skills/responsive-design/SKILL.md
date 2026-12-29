---
name: responsive-design
description: >-
  Responsive layout engineering and overflow debugging across mobile, tablet,
  and desktop viewports—covering intrinsic CSS Grid/Flexbox reflow, container
  queries, fluid typography with clamp(), mobile navigation, and responsive tables.
  Use when building multi-viewport layouts or fixing horizontal scroll/clipping.
  Do not use for non-layout logic changes or pure ARIA audits (use accessibility).
license: MIT
category: frontend
version: 1.0.0
metadata:
  author: fecode
---

## When to use

- creating responsive layouts that work across mobile, tablet, and desktop widths
- adapting desktop-first UI or navigation for narrow mobile viewports
- fixing layout collapse, wrapping bugs, or degraded behavior at specific widths
- debugging unexpected horizontal scrolling or overflow
- implementing fluid typography, spacing, or container-query sizing

## When not to use

- component business logic or state changes with no layout impact
- backend or data-layer work
- pure ARIA/screen-reader audits unrelated to layout (use `accessibility`)

## Instructions

- **Start from constraints, not device presets**: Inspect existing project breakpoints, container widths, and grid conventions first; identify the narrowest valid layout and let breakpoints emerge only where content actually breaks or overflows—not for arbitrary phone/tablet marketing widths.
- **Intrinsic fluid grids and flex reflow**: Use `grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr))` or `flex-wrap: wrap` with `flex-basis` so columns collapse without breakpoint proliferation; center wide pages with `max-width` + `margin-inline: auto`.
- **Fluid typography and readable measure**: Scale display headings smoothly with `clamp(min, preferred, max)` (e.g., `clamp(1.5rem, 4vw, 3rem)`), keep mobile body copy `>= 14px` (prefer `16px`), constrain long-form reading width to `55–80ch`, and define explicit truncation (`ellipsis` / `line-clamp`) or wrapping (`overflow-wrap: anywhere`) for long strings.
- **Component-specific responsive strategies**: Adapt each pattern deliberately—tables (horizontal scroll container, priority column collapse, or card reflow), cards (multi-column → single-column grid), sidebars (drawer, collapsible disclosure, or bottom nav—never simply `display: none` if containing primary navigation), modals (full-screen sheet on mobile → centered dialog on desktop), forms (stack labels above inputs), and toolbars (collapse secondary controls into an overflow menu).
- **Mobile navigation and touch ergonomics**: Ensure collapsed mobile navigation (drawer/sheet/bottom bar) preserves keyboard focus order and provides at least `44×44px` touch targets; never rely on `:hover`-only menus or reveals.
- **Horizontal overflow debugging**: Horizontal scrolling on `documentElement` is a defect unless intentionally scoped to a scroll region (such as a data table). Common culprits are `min-width: auto` on flex/grid children (missing `min-width: 0`), fixed pixel widths (`width: 500px`), unbreakable long URLs/IDs, missing `max-width: 100%` on media, and off-canvas absolute/fixed elements.

## Rules

- **Prevent flex/grid child blowout**: Set `min-width: 0` on flex items and grid tracks containing text truncation, code blocks, or scrollable tables.
- **Limit breakpoint sprawl**: Three to four content-driven breakpoints handle nearly all layouts; test intermediate widths between `320px`, `375px`, `768px`, `1024px`, `1280px`, and `1440px`.
- **Fix the root constraint, not `overflow-x: hidden`**: Never hide horizontal overflow on `body` to mask a fixed-width child—fix the overflowing element's width/min-width constraint directly.
- **Test with realistic long content**: Verify layout resilience with long user names, multi-word headings, large numbers, and empty states rather than short placeholder text.

## Workflow

1. Inspect the project's existing responsive tokens, breakpoint conventions, and surrounding layout components.
2. Design the constrained mobile/narrow layout first, then establish fluid grid/flex structure and `clamp()` scales.
3. Add breakpoints or `@container` rules only where layout structure genuinely needs to switch (navigation, sidebars, tables).
4. Audit for horizontal overflow (`min-width: 0`, fixed widths, unbreakable strings, media `max-width: 100%`), touch target sizes (`>= 44×44px`), and non-hover interaction paths across viewports.

## Anti-Patterns

- **Hiding overflow on `body`/`html` as a "fix"**: Clips content off-screen and breaks `position: sticky`—repair the overflowing child instead.
- **Fixed pixel widths inside fluid parents**: Setting `width: 800px` guarantees horizontal overflow below `800px`; use `width: 100%; max-width: 800px` or `min(100%, 800px)`.
- **Desktop-only `:hover` interactions**: Leaves touch users unable to reveal actions or tooltips.
- **Hiding essential navigation at mobile via `display: none`**: Provide a keyboard-accessible drawer, sheet, or bottom bar instead of dropping functionality.
- **Duplicated desktop and mobile DOM trees**: Maintain one semantic structure styled responsively unless interaction models fundamentally differ.

## Examples

### Breakpoint-Free Intrinsic Card Grid

```css
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 1rem;
}
```

### Preventing Flex Child Overflow on Long Strings

```css
.row {
  display: flex;
  gap: 0.75rem;
}

.row-title {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

> Pair with `browser-verification` to assert zero horizontal overflow at `375x812` and `1280x800` viewports when live browser tools are available.
