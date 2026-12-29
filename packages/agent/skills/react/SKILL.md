---
name: react
description: >-
  React 18 and 19+ component architecture, hooks, state ownership, concurrent
  primitives (ref prop, useActionState, use(), useOptimistic, Activity, useEffectEvent),
  React Compiler awareness, and render bug prevention. Use when authoring or
  debugging React components or hooks. Do not use for Next.js routing/caching (use nextjs).
license: MIT
compatibility: React 18 and 19+
category: framework
version: 2.2.0
paths:
  - "**/*.tsx"
  - "**/*.jsx"
metadata:
  author: fecode
---

## When to use

- writing React components
- managing React state
- authoring custom hooks
- debugging React component rendering or effect bugs
- adopting React 19+ APIs (`ref` prop, `useActionState`, `use()`, `useOptimistic`, `useTransition`)

## When not to use

- Next.js App/Pages Router caching, Server Actions, or routing (use `nextjs`)
- non-React frontend frameworks (use `vue` or `svelte`)
- pure CSS or Tailwind styling unrelated to React component structure

## Instructions

- **Inspect `package.json` and nearby components first**: Check React version (`17`/`18` vs. `19+`), React Compiler (`babel-plugin-react-compiler`), and established state/fetching libraries (React Query, SWR, Zustand, Context) before editing. Never introduce a new state library unasked.
- **React 19+ primitives (when `package.json` targets React 19+)**: Pass `ref` directly as a regular component prop (skip `forwardRef` boilerplate); use `useActionState` + `<form action={...}>` + `useFormStatus` for form mutations, `useOptimistic` for optimistic UI, and `use()` to read Promises or Context conditionally during render.
- **Modern React 19.x features (verify exact minor version in `package.json` first)**: Use `useEffectEvent` to separate non-reactive reads out of `useEffect` dependencies, `<Activity>` to toggle visibility while preserving subtree state, and explicit `<Fragment ref={...}>` on React 19.3+.
- **React Compiler awareness**: When React Compiler 1.0 is enabled in the project, omit routine `useMemo`, `useCallback`, and `React.memo` wrappers unless profiling demonstrates a need, and follow Rules of React strictly (pure renders, immutable state/props, no ref reads/writes during render).
- **RSC security awareness**: If the project uses React Server Components (`react-server-dom-*`), check lockfiles/manifests against patched RSC versions for `CVE-2025-55182` (`19.0.1+`, `19.1.2+`, `19.2.1+`) when auditing or upgrading dependencies.
- **Derived state and composition**: Compute derived values directly during render rather than duplicating them in state; lift state only as high as needed, and prefer composition (`children` / element slots) over Context for shallow trees.

## Rules

- **Audit `useEffect` necessity**: Only use `useEffect` to synchronize with external systems (subscriptions, timers, imperative DOM APIs). Never use `useEffect` to transform props/state into derived state or to execute button-click work that belongs in an event handler.
- **Immutable functional updates**: Never mutate state arrays/objects directly (`state.items.push(...)`), and use functional updaters (`setCount(c => c + 1)`) when next state depends on previous state.
- **Stable list keys and state resets**: Use stable unique IDs (not array indices) as `key` on lists that can reorder, filter, insert, or delete; use a `key` change to reset component state intentionally instead of `useEffect` prop syncing.
- **SSR hydration safety**: Guard browser-only APIs (`window`, `document`, `localStorage`) inside `useEffect` or client-only mounts in SSR-enabled apps.
- **Avoid 30-prop mega-components**: Keep component APIs composable with domain props or `children` slots; separate server-fetched cache data from local UI state.

## Workflow

1. Inspect `package.json` (React version, React Compiler, state/query libraries) and nearby components before designing changes.
2. Identify state ownership, derived values, event handlers vs. external-sync effects, and appropriate React 18 vs. 19+ primitives.
3. Apply the smallest consistent change covering loading, error, empty, and disabled states.
4. Run project typecheck, lint, and component/unit tests to verify hooks rules and behavior.

## Anti-Patterns

- **Unnecessary `useEffect` / duplicated derived state**: Mirroring props or state in `useEffect` triggers cascading renders and stale state—compute during render or reset via `key`.
- **Premature `useMemo` / `useCallback`**: Adds noise and memory overhead on cheap work and is redundant under React Compiler.
- **Redundant `forwardRef` on React 19+**: Accept `ref` directly in props when React 19+ is installed.
- **Array index `key` on dynamic lists**: Corrupts child state and input focus when items sort, filter, or prepend.
- **Direct state mutation**: Mutating state objects/arrays in place skips reference-equality re-renders.

## Examples

### React 19 Action Form and Direct ref Prop

```tsx
import { useActionState } from "react";

function TextInput({ ref, label }: { ref?: React.Ref<HTMLInputElement>; label: string }) {
  return (
    <label>
      {label}
      <input ref={ref} name="title" required />
    </label>
  );
}

export function RenameForm({ save }: { save: (prev: string | null, fd: FormData) => Promise<string | null> }) {
  const [error, submitAction, isPending] = useActionState(save, null);
  return (
    <form action={submitAction}>
      <TextInput label="Name" />
      {error && <p role="alert">{error}</p>}
      <button disabled={isPending}>{isPending ? "Saving..." : "Save changes"}</button>
    </form>
  );
}
```

### Derived Value and Event Handler (No useEffect)

```tsx
function ProfileHeader({ firstName, lastName }: { firstName: string; lastName: string }) {
  const fullName = `${firstName} ${lastName}`.trim();
  return <h1>{fullName}</h1>;
}
```

## References
- React 19+ & Compiler Reference: references/react-19.md (Direct `ref`, `useActionState`, `use()`, `<Activity>`, `useEffectEvent`, React Compiler rules, and RSC patch versions)
