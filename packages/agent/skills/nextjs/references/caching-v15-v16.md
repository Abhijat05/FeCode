# Next.js 14 vs. 15 vs. 16 Caching & Request APIs Matrix

| Feature / Behavior | Next.js 14 | Next.js 15 | Next.js 16 (`cacheComponents: true`) |
| :--- | :--- | :--- | :--- |
| `fetch()` default | Cached (`force-cache`) | **Uncached (`no-store`)** | Dynamic at request time unless inside `'use cache'` |
| `GET` Route Handlers | Cached statically unless reading request APIs | **Uncached by default** (opt-in `export const dynamic = "force-static"`) | Dynamic unless `'use cache'` wraps data loader |
| Client Router Cache (Page segments) | Cached `staleTime` automatically | **`staleTime: 0`** for page segments (re-fetches on navigation) | Respects `'use cache'` + Suspense boundaries |
| `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` | Synchronous (mostly) | **Async (`await params`, `await cookies()`)** | **Async**; cannot be called directly inside `'use cache'` |
| Caching Directives | `revalidate`, `fetchCache`, `unstable_cache` | Same + experimental `use cache` | **`'use cache'`** + `cacheLife(...)` + `cacheTag(...)` + `connection()` in `<Suspense>` |

## Invalidation Patterns
- **Read-your-own-writes inside Server Actions (Next.js 15/16):** Use `updateTag(tag)` (when immediate read-after-write expiry is needed in Next 16) or `revalidateTag(tag, ...)` / `revalidatePath(path)` after mutation rather than client reload hacks.
- **Request-Time Opt-In in Next.js 16:** Wrap dynamic request-bound subtrees (`cookies()`, `headers()`, `connection()`, `searchParams`) inside `<Suspense fallback={...}>` so static shell prerendering succeeds cleanly with `cacheComponents: true`.
- **Safe Caching Key Rule:** Extract `const { value } = (await cookies()).get(...)` in the non-cached wrapper and pass `value` as a primitive parameter to `'use cache'` helper functions.
