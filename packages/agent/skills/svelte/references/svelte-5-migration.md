# Svelte 4 vs. Svelte 5 Runes & Module Rules

## Syntax Equivalence Reference

| Concept | Svelte 3 / 4 | Svelte 5 (Runes Mode) |
| :--- | :--- | :--- |
| Props | `export let title = "Hi";` | `let { title = "Hi", value = $bindable() } = $props();` |
| Local reactive state | `let count = 0;` | `let count = $state(0);` |
| Large immutable state | `let list = [];` | `let list = $state.raw([]);` (update via full reassignment) |
| Derived state | `$: doubled = count * 2;` | `let doubled = $derived(count * 2);` / `$derived.by(...)` |
| Side effects | `$: { console.log(count); }` | `$effect(() => { console.log(count); return () => cleanup(); });` |
| Events | `on:click={handler}` / `createEventDispatcher()` | `onclick={handler}` / callback props (`onsubmit?: () => void`) |
| Content projection | `<slot name="header" />` | `{#snippet header()}...{/snippet}` + `{@render header?.()}` |

## `.svelte.ts` / `.svelte.js` Export Traps
Svelte 5 compiles `.svelte.ts` module files with rune transforms.
- **Forbidden:** `export let count = $state(0);` with direct reassignment `count++` (throws compile error `state_invalid_export` because importers hold stale primitive bindings).
- **Safe Option A:** `export const counter = $state({ count: 0 });` (mutate `counter.count += 1`).
- **Safe Option B:** Keep `let count = $state(0)` non-exported and expose getter + mutator functions (`export function getCount() { return count; }`).

## Serialization & External SDK Boundary
Reactive proxies created by `$state(...)` throw or serialize extra proxy metadata if passed directly into `structuredClone()`, `postMessage()`, or some browser libraries. Unwrap via `$state.snapshot(myState)` first.

## Verification
Always prefer `npx sv check` (or `npx svelte-check`) alongside Vite build tests to catch snippet type mismatches and rune compile errors.
