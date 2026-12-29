---
name: css
description: >-
  Modern CSS architecture, cascade layers (@layer), @property typed variables,
  specificity control, container queries, logical properties, fluid sizing with
  clamp(), and oklch()/color-mix()/light-dark() color functions. Use when editing
  stylesheets or CSS Modules. Do not use for Tailwind utility projects (use tailwind).
license: MIT
category: styling
version: 2.2.0
paths:
  - "**/*.css"
  - "**/*.scss"
  - "**/*.sass"
  - "**/*.less"
  - "**/*.module.css"
metadata:
  author: fecode
---

## When to use

- writing or refactoring plain CSS, CSS Modules, or Sass/Less stylesheets
- structuring cascade layers (`@layer`), typed custom properties (`@property`), or container queries
- resolving specificity conflicts, stacking context (`z-index`) bugs, or `position: sticky` clipping
- adopting logical properties, `clamp()`, `oklch()`, `color-mix()`, or `light-dark()`

## When not to use

- projects using Tailwind CSS utility classes (use `tailwind`)
- multi-viewport breakpoint and overflow layout planning unrelated to CSS mechanics (use `responsive-design`)

## Instructions

- **Inspect `package.json` and existing stylesheets first**: Confirm whether the project uses plain CSS, CSS Modules (`.module.css`), Sass/Less, PostCSS, or Tailwind, and follow its naming convention (e.g., BEM, module classes). Never drop Tailwind classes into a CSS Modules or plain CSS project.
- **Structure the cascade with `@layer`**: Use `@layer reset, base, components, utilities;` to control cross-file precedence cleanly instead of escalating selector specificity or `!important`.
- **Typed custom properties (`@property`)**: Register custom properties with explicit `syntax`, `inherits`, and `initial-value` when animating colors, angles, or numeric tokens.
- **Container-driven & fluid sizing**: Use `container-type: inline-size` with `@container` queries for reusable component adaptation, `clamp(min, preferred, max)` for fluid scales, and `min-width: 0` on flex/grid children that contain truncating or scrollable content.
- **Modern color functions**: Prefer `oklch()` for perceptually uniform palettes, `color-mix(in oklch, ...)` for hover/muted derivations, and `light-dark()` with `color-scheme: light dark` when existing project styles/browserslist permit.

## Rules

- **Use logical properties**: Prefer `inline-size`, `max-inline-size`, `margin-inline`, `padding-block`, and `inset-inline` over physical left/right/width rules in new stylesheets to support RTL layouts cleanly.
- **Isolate stacking contexts instead of inflating `z-index`**: Check which ancestor creates a stacking context (`transform`, `opacity < 1`, `filter`, `isolation: isolate`, positioned `z-index`), and put `isolation: isolate` on component roots rather than setting `z-index: 99999`.
- **Keep selectors flat**: Avoid deep descendant chains (`.card .body .title span`) and `!important`; match existing selector flat specificity or resolve precedence via `@layer`.
- **Respect browser baseline**: Check `browserslist` and existing CSS files before introducing newer CSS features such as `@scope` or CSS anchor positioning.

## Anti-Patterns

- **`!important` and selector escalation**: Breaks cascade predictability and forces future overrides into specificity wars.
- **Arbitrary `z-index: 99999`**: Fails whenever an element sits inside a lower parent stacking context; fix the stacking context or use `isolation: isolate`.
- **Fixed widths on fluid containers**: Writing `width: 720px` causes horizontal overflow on mobile—use `inline-size: min(100%, 720px)` or `max-inline-size`.
- **`overflow: hidden` breaking sticky elements**: Setting `overflow: hidden` on an ancestor disables `position: sticky`—use `overflow: clip` when you only need visual clipping.

## Workflow

1. Inspect `package.json` and nearby stylesheets to verify the styling system, naming convention, and browser baseline.
2. Check stacking contexts, flex/grid `min-width: 0`, and cascade layers before adding new CSS rules.
3. Run project CSS linting (e.g., Stylelint), build, and layout verification checks.

## Examples

### Cascade Layers and Modern Color Tokens

```css
@layer base, components;

@layer components {
  .btn-primary {
    background-color: var(--color-accent);
    border-radius: 0.5rem;
    padding-block: 0.5rem;
    padding-inline: 1rem;
  }

  .btn-primary:hover {
    background-color: color-mix(in oklch, var(--color-accent) 85%, black);
  }
}
```

### Isolated Component with Container Query

```css
.panel-shell {
  container-type: inline-size;
  isolation: isolate;
}

@container (min-width: 420px) {
  .panel-shell__grid {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 1rem;
  }
}
```
