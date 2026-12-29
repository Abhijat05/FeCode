---
name: svelte
description: >-
  Svelte 4 and Svelte 5 runes ($state, $derived, $effect, $props, $bindable),
  snippets, .svelte.ts shared state modules, $state.raw/$state.snapshot, and
  SvelteKit boundaries. Use when editing .svelte components, .svelte.ts modules,
  or SvelteKit routes. Do not use for React, Vue, or non-Svelte projects.
license: MIT
compatibility: Svelte 4, Svelte 5, and SvelteKit
category: framework
version: 2.2.0
paths:
  - "**/*.svelte"
  - "**/*.svelte.ts"
  - "**/*.svelte.js"
  - "svelte.config.*"
metadata:
  author: fecode
---

## When to use

- authoring or debugging `.svelte` components or `.svelte.ts`/`.svelte.js` modules
- working with Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`, `$bindable`, `{#snippet}`)
- working with Svelte 3/4 reactive declarations (`$:`), slots, or Svelte stores
- editing SvelteKit routes (`+page.ts`, `+page.server.ts`) and form actions

## When not to use

- React, Vue, or standalone CSS layout tasks unrelated to Svelte
- backend projects without Svelte or SvelteKit

## Instructions

- **Inspect `package.json` and `svelte.config.*` first**: Determine whether the project uses Svelte 3/4 (`export let`, `$:`, `<slot>`, `on:click`) or Svelte 5 runes (`$props()`, `$state`, `$derived`, `$effect`, `onclick`, `{#snippet}`), and check whether `@sveltejs/kit` is installed. Never assume SvelteKit in a plain Svelte app, and match the project's existing Svelte version.
- **Svelte 5 props, callbacks, and `$bindable()`**: Destructure props with `let { title, value = $bindable() } = $props();`—omitting `$bindable()` breaks parent `bind:value` two-way binding. Prefer callback props (`onclick`, `onChange`) over `createEventDispatcher` in Svelte 5.
- **Svelte 5 snippets vs. legacy slots**: Use `{#snippet item(row)}` and `{@render item(row)}` (plus `children` snippet prop) in Svelte 5 instead of `<slot>`; do not pass `{#snippet}` props to an unmigrated Svelte 4 child component expecting slots.
- **Svelte 5 `.svelte.ts` / `.svelte.js` module rules**: Never directly export a reassigned `$state` primitive (`export let count = $state(0)` triggers `state_invalid_export`); export a `const` object/class whose properties mutate (`export const counter = $state({ count: 0 })`) or keep `$state` private and export getter/setter functions.
- **Shallow and plain state (`$state.raw`, `$state.snapshot`)**: Use `$state.raw` for large immutable arrays/objects updated via full reassignment, and wrap reactive state in `$state.snapshot(...)` before `JSON.stringify()`, `structuredClone()`, or passing to external non-Svelte libraries.

## Rules

- **Prefer `$derived` / `$derived.by` over `$effect`**: Compute derived values with `$derived` (or `$derived.by(() => ...)`); reserve `$effect` (and `$effect.pre` for pre-DOM reads) strictly for external side effects, returning cleanup functions where needed.
- **SSR-safe IDs in Svelte 5**: Use `$props.id()` instead of mutable module-level counters so server and client IDs match.
- **Keep local state local**: Avoid global stores for component-scoped UI state (like `isOpen`); pass props, snippets, or context for subtree state, and use SvelteKit server load/actions only when `@sveltejs/kit` is present.
- **Svelte 3/4 reactivity**: In Svelte 3/4 components, trigger updates by reassigning arrays/objects (`items = [...items, next]`) rather than mutating with `.push()`.

## Anti-Patterns

- **Exporting reassigned `$state` from `.svelte.ts`**: Fails Svelte 5 compilation (`state_invalid_export`)—mutate properties on an exported `const` object or export functions.
- **Using `$effect` for derived state**: Causes redundant updates and synchronization bugs—use `$derived` or `$derived.by`.
- **Passing `$state` proxies to `structuredClone()` or external SDKs**: Fails or leaks Proxy wrappers without `$state.snapshot()`.
- **Missing `$bindable()` on Svelte 5 bound props**: Breaks parent `bind:value` synchronization.

## Workflow

1. Inspect `package.json` (Svelte version, `@sveltejs/kit`) and `svelte.config.*` before editing.
2. Match the component's Svelte 4 or Svelte 5 conventions without mixing incompatible slot/snippet or event syntax.
3. Run `npx sv check` (or `svelte-check`) alongside project lint, typecheck, and test scripts.

## Examples

### Svelte 5 Bindable Input and Snippet

```svelte
<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    value = $bindable(""),
    label,
    hint
  }: { value?: string; label: string; hint?: Snippet } = $props();
  const id = $props.id();
</script>

<label for={id}>{label}</label>
<input {id} bind:value />
{#if hint}{@render hint()}{/if}
```

### Shared State Module (counter.svelte.ts)

```ts
export const counter = $state({ count: 0 });

export function increment() {
  counter.count += 1;
}
```

## References
- Svelte 4 -> Svelte 5 Migration & Trap Reference: references/svelte-5-migration.md (Rune equivalents, `.svelte.ts` exports, `$state.snapshot`, and `npx sv check`)
