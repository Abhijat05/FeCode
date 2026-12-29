---
name: typescript-frontend
description: >-
  Enforce strict TypeScript contracts across frontend components, hooks, props,
  discriminated UI states, runtime schema validation, and typed DOM events.
  Use automatically whenever authoring or refactoring .ts and .tsx frontend code.
  Do not use for CSS styling decisions (use css or tailwind) or non-TypeScript files.
license: MIT
compatibility: TypeScript 5.5+
paths:
  - "**/*.ts"
  - "**/*.tsx"
  - "tsconfig*.json"
user-invocable: false
metadata:
  author: fecode
  category: architecture
  version: "2.0.0"
---

# TypeScript Frontend Engineering

## When to use
- Defining React, Vue, or Svelte component prop interfaces and callback signatures
- Modeling multi-state async UI (`idle`, `loading`, `error`, `ready`) with discriminated unions
- Typing synthetic DOM events, refs, generics, and external API response boundaries

## When not to use
- Styling layout, typography, or responsive tokens without TypeScript changes (use `css`, `tailwind`, or `responsive-design`)
- Pure runtime browser debugging unrelated to static types (use `frontend-debugging`)

## Instructions

### 1. Explicit Component & State Contracts
- Model mutually exclusive UI states (`loading` / `error` / `success`) as discriminated unions (`{ status: "loading" } | { status: "error"; error: string } | { status: "ready"; data: T }`) rather than independent optional booleans (`isLoading?`, `error?`, `data?`) that permit impossible combinations.
- Prefer explicit `interface` or `type` definitions for component props; keep polymorphic/wrapper props exact via `ComponentPropsWithoutRef<T>` or framework equivalents.
- Use `import type` for type-only imports (`verbatimModuleSyntax` safe) and avoid leaking runtime side effects or circular dependencies across barrel files.

### 2. Boundary Validation & Safe Narrowing
- Treat data crossing network, `localStorage`, URL search params, and form boundaries as `unknown` until validated (e.g., Zod `safeParse` or explicit type guards). Never cast `response.json() as User` blindly.
- Never silence type errors with `any`, `as unknown as T` chains, or non-null assertions (`!`) unless an invariant was directly verified immediately above.
- Use `satisfies` when validating configuration/token objects against a schema while preserving literal key autocomplete.

### 3. Event & Ref Typing
- Match exact DOM element generics (`React.ChangeEvent<HTMLInputElement>`, `React.FormEvent<HTMLFormElement>`, `React.RefObject<HTMLButtonElement | null>`).
- Derive option arrays and union types from `as const` tuples (`const STATUSES = ["open", "closed"] as const; type Status = (typeof STATUSES)[number];`) so runtime lists and static types cannot drift.

## Workflow
1. Inspect `tsconfig.json` via `read_file` to verify `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and module resolution settings before adding types.
2. Author or refine shared domain types and prop interfaces from the closest canonical module instead of duplicating local interfaces.
3. Run project `tsc --noEmit` via `execute_command` after type edits to confirm zero compiler errors across callers.

## Rules
- Verify exact symbol names, prop keys, and optionality on imported modules before referencing them.
- Guard nullable refs, indexed array lookups (`noUncheckedIndexedAccess`), and DOM queries before dereferencing.
- Prefer narrow generic constraints over wide index signatures (`Record<string, any>`).

## Anti-Patterns
- Writing `(props: any)` or `as any` to bypass mismatched component contracts.
- Representing loading/error/data with three loosely coupled booleans that allow `isLoading: true` and `error: "failed"` simultaneously.
- Duplicating API DTO types manually when an inferred schema or shared workspace type already exists.

## Examples

### Discriminated UI Request State Over Loosely Coupled Booleans
```tsx
type AsyncViewState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

function renderBody<T>(state: AsyncViewState<T>, renderData: (data: T) => React.ReactNode) {
  switch (state.status) {
    case "idle":
      return null;
    case "loading":
      return <Spinner />;
    case "error":
      return <ErrorBanner message={state.message} />;
    case "ready":
      return renderData(state.data);
  }
}
```
