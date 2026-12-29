# React 19+ Primitives & Rules of React Reference

## 1. Direct `ref` Prop (React 19+)
`forwardRef` is no longer needed for function components in React 19+:
```tsx
function TextField({ ref, ...props }: React.ComponentProps<"input">) {
  return <input ref={ref} {...props} />;
}
```
Cleanup callbacks are also supported directly from `ref` callbacks (`return () => cleanup()`).

## 2. Form Actions, `useActionState`, `useFormStatus`, `useOptimistic`
- Prefer `<form action={formAction}>` + `useActionState(actionFn, initialState)` to manage pending flags (`isPending`) and server error/validation state atomically without manual `useState(loading)` + `try/catch` boilerplate.
- Read parent form submission state inside nested submit buttons via `const { pending } = useFormStatus()` from `react-dom`.
- Apply `useOptimistic(serverList, updater)` only around async transitions so automatic rollback occurs on rejection.

## 3. `use()`, `<Activity>`, and `useEffectEvent`
- `use(Context)` can be called conditionally (unlike `useContext`), and `use(promise)` unwraps cached/SSR-passed Promises directly under `<Suspense>`.
- `<Activity mode={isOpen ? "visible" : "hidden"}>` preserves component DOM/React state while suspending background effects and lowering render priority.
- `useEffectEvent` extracts non-reactive callbacks/values used inside `useEffect` without adding stale re-subscription dependencies.

## 4. React Compiler Rules (When Enabled)
When `babel-plugin-react-compiler` / `react-compiler-runtime` is configured in `package.json`:
1. Never read or mutate `ref.current` during render.
2. Never mutate values after passing them to JSX props or hooks.
3. Keep components and hooks idempotent given identical props/state; remove redundant manual `useMemo` / `useCallback`.

## 5. React Server Components Security Patch Baseline
For projects shipping `react-server-dom-webpack` / `react-server-dom-turbopack` / Next.js App Router, verify lockfile versions include `CVE-2025-55182` serialization patches (`React 19.0.1+`, `19.1.2+`, or `19.2.1+`).
