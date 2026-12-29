# CSS, Layout & Hydration Debugging Traps

## 1. Unexpected Horizontal Overflow in Flex / Grid
- **Symptom:** A card row or header causes page-wide horizontal scroll or ignores `text-overflow: ellipsis`.
- **Root Cause:** Flex and grid tracks default to `min-width: auto`, preventing shrinking below intrinsic content width.
- **Fix:** Add `min-width: 0` (Tailwind `min-w-0`) on the flex/grid child wrapping long text, tables, or `pre` blocks—never slap `overflow-x: hidden` onto `<body>`.

## 2. `position: sticky` Fails to Stick
- **Symptom:** Sticky header or sidebar scrolls away normally.
- **Root Cause:** Either (a) missing `top`/`inset-block-start` offset, (b) an ancestor has `overflow: hidden | auto | scroll`, or (c) the sticky element fills the entire height of its direct grid/flex parent (`align-self: stretch`).
- **Fix:** Replace `overflow: hidden` on ancestors with `overflow: clip`, specify `top: 0`, and set `align-self: start` when inside Flex/Grid.

## 3. Ignored High `z-index` Overlays
- **Symptom:** A dropdown, popover, or tooltip with `z-index: 9999` renders behind a sibling card or header.
- **Root Cause:** A parent element created an isolated stacking context via `transform`, `opacity < 1`, `filter`, `backdrop-filter`, `isolation: isolate`, or `position + z-index`.
- **Fix:** Portal floating layers to `document.body` (or Top Layer `<dialog>` / `popover`), or raise/remove the parent stacking context intentionally instead of inflating numbers.

## 4. Hydration Mismatches (SSR / React / Next.js)
- **Symptom:** `Hydration failed because the initial UI does not match what was rendered on the server`.
- **Common Causes:**
  1. Reading `window.innerWidth`, `localStorage`, `Date.now()`, `Math.random()`, or locale formatting without fixed timezone directly during initial render.
  2. Invalid HTML nesting (`<p>` containing `<div>`, `<a>` inside `<a>`, `<table>` missing `<tbody>`).
  3. Browser extensions modifying DOM outside client mount boundary.
- **Fix:** Gate browser-only UI reads behind `useEffect` / mounted state, pass deterministic ISO/locale props from server, and fix invalid HTML nesting.
