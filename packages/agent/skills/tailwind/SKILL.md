---
name: tailwind
description: >-
  Tailwind CSS v3 and v4 utility styling, CSS-first @theme tokens,
  @custom-variant dark mode, v4 utility renames, responsive spacing, and interactive
  state modifiers. Use whenever styling with Tailwind utility classes or editing
  Tailwind config/CSS entrypoints. Do not use for non-Tailwind CSS projects (use css).
license: MIT
compatibility: Tailwind CSS v3 and v4
category: styling
version: 2.2.0
paths:
  - "tailwind.config.*"
  - "postcss.config.*"
  - "**/*.css"
  - "**/*.tsx"
  - "**/*.jsx"
  - "**/*.vue"
  - "**/*.svelte"
metadata:
  author: fecode
---

## When to use

- styling UI components with Tailwind CSS utility classes
- fixing Tailwind spacing, responsive breakpoints, or state variants
- configuring Tailwind CSS v4 `@import "tailwindcss"`, `@theme` tokens, or `@custom-variant dark`
- migrating or maintaining Tailwind v3 `tailwind.config.*` projects

## When not to use

- projects that do not use Tailwind CSS (use `css` for plain CSS, CSS Modules, or Sass)
- component state, routing, or backend logic unrelated to Tailwind styling

## Instructions

- **Inspect `package.json` and styling configuration first**: Determine the Tailwind version (`^3.x` vs. `^4.x`), CSS entrypoints (`@import "tailwindcss";` vs. `@tailwind base;`), and any `tailwind.config.*` or `@theme` tokens before writing classes. Never introduce Tailwind into a non-Tailwind project or recreate a legacy JS config inside a CSS-first Tailwind v4 setup.
- **Tailwind CSS v4 (CSS-first architecture)**: Uses `@import "tailwindcss";`, `@tailwindcss/vite` or `@tailwindcss/postcss`, automatic source scanning, and `@theme { --color-*: ...; }` blocks in CSS that compile directly into native CSS custom properties.
- **Tailwind CSS v4 dark mode**: Class-based dark mode in v4 requires `@custom-variant dark (&:where(.dark, .dark *));` in CSS rather than `darkMode: "class"` in JS; always match the project's existing dark-mode setup.
- **Tailwind CSS v4 renamed utilities**: Account for v4 scale and utility renames—`shadow-sm` → `shadow-xs`, `shadow` → `shadow-sm`, `rounded-sm` → `rounded-xs`, `blur-sm` → `blur-xs`, `ring` → `ring-3`, `bg-gradient-to-*` → `bg-linear-to-*`, `outline-none` → `outline-hidden` (because v4 `outline-none` literally sets `outline-style: none`), and trailing `!` modifier (`flex!` instead of `!flex`).
- **Tailwind CSS v3 projects**: Read `tailwind.config.js` / `tailwind.config.ts` for custom tokens and dark-mode strategy (`class` vs. `media`), and keep v3 utility names (`bg-gradient-to-*`, `outline-none`, `shadow-sm`) when the project is on v3.

## Rules

- **Prefer existing project tokens**: Use `@theme` variables or configured theme scales rather than arbitrary bracket values (`bg-[#...]`, `text-[14px]`); reserve arbitrary values strictly for genuine one-offs.
- **Avoid `@apply` sprawl**: Extract repeated multi-utility patterns into framework components (React/Vue/Svelte) rather than `@apply` classes unless the project already standardizes on `@apply`.
- **Keep static class strings scannable**: Never build utility names with dynamic template interpolation (`bg-${color}-500`); map variants to complete static class strings so Tailwind's compiler includes them.
- **Design fluidly with complete states**: Apply mobile-first layout utilities, add breakpoints only where layout breaks, and define `hover:`, `focus-visible:`, `active:`, and `disabled:` states cleanly using `group` / `peer` when needed.

## Anti-Patterns

- **Dynamic class string interpolation**: `\`text-${variant}-600\`` breaks static utility detection in both v3 and v4—use an explicit variant map of full static class names.
- **Applying v3 config mental models to v4**: Looking for `tailwind.config.js` or emitting `bg-gradient-to-r` / `outline-none` in a v4 codebase without matching the project's CSS `@theme` setup.
- **Arbitrary value sprawl**: Flooding components with `w-[64px]` or hardcoded hex colors instead of `w-16` and project design tokens.
- **Contradictory utilities**: Stacking conflicting utilities like `p-4 p-6` on the same element.

## Workflow

1. Inspect `package.json`, main CSS entrypoints, and `tailwind.config.*` (if present) to identify Tailwind version, dark-mode setup, and theme tokens.
2. Style components using existing tokens, responsive utilities, and complete interactive state variants.
3. Run project lint, typecheck, and build scripts to verify CSS compilation and zero broken classes.

## Examples

### Tailwind v4 CSS-First Entry & Dark Variant

```css
@import "tailwindcss";

@custom-variant dark (&:where(.dark, .dark *));

@theme {
  --color-brand: oklch(0.58 0.19 255);
  --radius-card: 0.5rem;
}
```

### Static Variant Map (Safe for Utility Scanning)

```tsx
const TONE_CLASSES: Record<"info" | "danger", string> = {
  info: "bg-sky-50 text-sky-900 border-sky-200",
  danger: "bg-red-50 text-red-900 border-red-200"
};
```

## References
- Tailwind v3 vs v4 Migration Matrix: references/v4-migration.md (CSS-first `@theme`, `@custom-variant dark`, and utility renames)
