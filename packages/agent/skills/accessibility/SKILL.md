---
name: accessibility
description: >-
  Web accessibility engineering covering native semantic HTML, ARIA widget
  contracts, keyboard navigation, focus management, modal focus restoration,
  form error associations, WCAG AA contrast, and reduced motion. Use when
  building or auditing interactive controls, keyboard flows, landmarks, or contrast.
  Do not use for purely visual aesthetic changes unrelated to usability (use frontend-design).
license: MIT
category: accessibility
version: 2.2.0
metadata:
  author: fecode
---

## When to use

- building or auditing interactive controls (dialogs, menus, tabs, disclosures, forms)
- fixing keyboard navigation, tab order, focus visibility, or focus-trap bugs
- writing semantic HTML landmarks and ARIA state attributes
- verifying WCAG AA color contrast, form labels, or `prefers-reduced-motion`

## When not to use

- pure visual styling or aesthetic polish unrelated to usability/contrast (use `frontend-design`)
- backend API or non-UI code
- responsive column/grid reflow unrelated to keyboard/focus/target accessibility (use `responsive-design`)

## Instructions

- **Inspect project tooling first**: Check `package.json` and ESLint config for accessibility linters (`eslint-plugin-jsx-a11y`, `axe-core`, `@axe-core/playwright`) and accessible primitive libraries (Radix UI, React Aria, Headless UI) already used by the project, and reuse those primitives instead of hand-rolling complex widgets.
- **Semantic HTML before ARIA**: Use native elements (`<button type="button">`, `<a href>`, `<nav>`, `<main>`, `<label>`) wherever possible—never recreate clickable `<div onClick>` controls or add redundant roles like `<button role="button">` or `<nav role="navigation">`.
- **Buttons vs. links**: Use `<button>` for state changes, form actions, and toggles; use `<a href>` for navigation to routes or anchors.
- **Keyboard and focus discipline**: Every interactive element must be reachable in logical DOM tab order (`tabindex="0"` only when building custom controls, never positive `tabindex`), activatable via `Enter`/`Space` (and `Escape`/arrow keys for composite widgets), and visibly styled on `:focus-visible`.
- **Dynamic overlays and live status**: Trap focus inside open modal dialogs, close on `Escape`, and restore focus to the triggering element on close; announce async validation errors and status updates with `aria-live` (`role="alert"` / `role="status"`).
- **Forms, color, and motion**: Associate every input with a visible `<label>` or `aria-label`, link errors via `aria-describedby` / `aria-invalid="true"`, meet WCAG AA contrast (`>= 4.5:1` normal text, `>= 3:1` large text and UI components), never convey status by color alone, and honor `prefers-reduced-motion`.

## Rules

- **Never remove focus outlines without a high-contrast replacement**: Removing `outline` on `:focus` without `:focus-visible` styling fails keyboard accessibility immediately.
- **Never use ARIA to patch broken tag choice**: Replace `<div role="button">` with `<button>` instead of layering `tabindex` and key handlers unless a native tag is genuinely impossible.
- **Check icon-only controls and images**: Every icon button must have an accessible name (`aria-label` or `sr-only` text), informative images need descriptive `alt`, and decorative icons/images use `aria-hidden="true"` / `alt=""`.
- **Verify honestly**: Run existing project a11y lint/test tools (`eslint-plugin-jsx-a11y`, `axe`, Playwright `browser_snapshot` a11y tree / `browser_press_key` if connected); never claim automated accessibility checks passed unless actually executed.

## Workflow

1. Inspect `package.json` and existing components to see whether Radix/React Aria/Headless UI or a11y lint plugins are configured.
2. Audit semantic tags, form labels/descriptions, keyboard operability, `:focus-visible` rings, modal focus restoration, contrast, and non-color state cues.
3. Run project lint, accessibility tests, and keyboard walkthrough checks (or live browser accessibility snapshot checks when available).

## Anti-Patterns

- **Clickable `<div>` or `<span>`**: Unfocusable by keyboard and silent to `Enter`/`Space`—use `<button>`.
- **Placeholder-only inputs**: Placeholders disappear on input and fail screen-reader/cognitive clarity—pair every input with `<label>` (or explicit `aria-label`).
- **`outline: none` without `:focus-visible`**: Strands keyboard users with no active focus indicator.
- **Color-only errors or status**: Adding only a red border without icon/text/`aria-invalid` excludes color-vision-deficient and screen-reader users.
- **Modal focus leak**: Opening a dialog without moving focus inside or returning focus on close.

## Examples

### Accessible Form Field with Error Association

```tsx
<div>
  <label htmlFor="email">Work email</label>
  <input
    id="email"
    type="email"
    aria-invalid={Boolean(error)}
    aria-describedby={error ? "email-error" : undefined}
  />
  {error && (
    <p id="email-error" role="alert">
      {error}
    </p>
  )}
</div>
```

### Icon-Only Action Button

```tsx
<button type="button" aria-label="Close settings dialog" onClick={onClose}>
  <CloseIcon aria-hidden="true" />
</button>
```

## References
- ARIA Widget Contracts: references/aria-widgets.md (Keyboard and ARIA role requirements for dialogs, tabs, menus, disclosures, live regions, and forms)
