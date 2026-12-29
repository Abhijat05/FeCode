---
name: design-system-components
description: >-
  Architect composable, reusable UI component APIs, variant systems, design-token
  contracts, and accessible headless/styled primitives without boolean prop bloat.
  Use when designing shared component libraries, refactoring monolithic UI components,
  or standardizing tokens across packages. Do not use for one-off landing page visuals
  (use frontend-design) or CSS cascade tweaks (use css).
license: MIT
metadata:
  author: fecode
  category: architecture
  version: "1.0.0"
---

# Design System Component Architecture

## When to use
- Creating shared primitive components (`Button`, `Dialog`, `Select`, `Input`, `DataTable`)
- Refactoring components suffering from boolean prop explosion (`isCompact`, `hasLeftIcon`, `noBorder`, `altLayout`)
- Defining design tokens (`--surface-*`, `--ink-*`, spacing, radius, elevation) and variant APIs

## When not to use
- Visual art direction of a single marketing hero without reusable component architecture (use `frontend-design`)
- Debugging an isolated browser layout glitch (use `frontend-debugging`)

## Instructions

### 1. Favor Composition Over Boolean Prop Explosion
- Replace mutually exclusive boolean flags (`isPrimary`, `isDanger`, `isGhost`) with a single discriminated `variant` / `size` prop or compound subcomponents (`Dialog.Root`, `Dialog.Trigger`, `Dialog.Content`).
- Provide clean `children` / slot composition instead of baking dozens of optional `titleRight`, `subHeader`, `footerExtra` props into one monolith.

### 2. Inspect Existing Primitives & Tokens First
- Search the project (`search_files`, `read_file`) for existing UI primitives (Radix, Base UI, shadcn/ui, headless components) and token definitions (`@theme`, CSS variables, theme files) before creating new primitives.
- Keep semantic token names role-based (`--surface-elevated`, `--text-muted`, `--border-subtle`) rather than raw color names (`--gray-200`) inside components.

### 3. Single Source of Ref, Class Merging & Focus Contracts
- Forward `ref` cleanly (direct `ref` prop in React 19+, `forwardRef` in React 18) and merge consumer `className` overrides cleanly without breaking core interactive styles.
- Bake keyboard focus (`:focus-visible`), `disabled` / `aria-disabled`, and slot ID wiring directly into the primitive so consumers get accessible behavior by default.

## Workflow
1. Audit existing components and token files via `search_files` and `read_file` to align naming, exports, and styling utility conventions.
2. Separate headless state/a11y mechanics from styled presentation where complexity warrants (`Dialog`, `Combobox`, `Tabs`).
3. Verify consumers compile cleanly with `npx tsc --noEmit` and cover variant/keyboard behavior with unit tests (`frontend-testing`).

## Rules
- Never invent a parallel button/modal/input primitive if the workspace already maintains one unless fixing a structural limitation explicitly requested by the user.
- Keep component public APIs small, orthogonal, and self-documenting through explicit TypeScript unions.
- Avoid coupling design-system primitives directly to app-specific routing or data fetching hooks.

## Anti-Patterns
- Adding 5+ boolean props to customize sub-regions instead of exporting composable subcomponents.
- Hardcoding hex values inside primitive CSS instead of referencing CSS custom properties or `@theme` tokens.
- Blocking consumer `className`, `aria-*`, or `data-*` attributes from forwarding to the underlying DOM element.

## Examples

### Compound Component API Over Prop Sprawl
```tsx
// Prefer composable slots instead of 8 configuration props
<Card>
  <Card.Header>
    <Card.Title>Billing</Card.Title>
    <Card.Action><Button size="sm" variant="ghost">Manage</Button></Card.Action>
  </Card.Header>
  <Card.Body>{content}</Card.Body>
</Card>
```
