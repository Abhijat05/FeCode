---
name: nextjs
description: >-
  Next.js App Router and Pages Router architecture covering Next.js 14/15/16
  caching and 'use cache', async request APIs, RSC boundaries, Server Action
  authorization, Route Handlers, and Suspense streaming. Use when editing app/,
  pages/, or next.config.*. Do not use for generic React state unrelated to Next.js (use react).
license: MIT
compatibility: Next.js 14, 15, and 16
category: framework
version: 2.2.0
paths:
  - "app/**"
  - "src/app/**"
  - "pages/**"
  - "src/pages/**"
  - "next.config.*"
metadata:
  author: fecode
---

## When to use

- building or debugging Next.js pages, layouts, or Route Handlers
- authoring Server Components or `'use client'` Client Components
- configuring Next.js 14, 15, or 16 caching, `'use cache'`, or revalidation
- implementing or securing Server Actions (`'use server'`)
- updating `next.config.*` or fixing hydration and routing bugs

## When not to use

- generic React hooks, state, or component logic unrelated to Next.js (use `react`)
- pure CSS or Tailwind layout styling unrelated to Next.js routing/RSC (use `tailwind` or `css`)
- standalone backend APIs or database migrations outside Next.js

## Instructions

- **Inspect `package.json` and layout first**: Check the installed Next.js major version (14 vs. 15 vs. 16), `next.config.*` (`cacheComponents`), and whether the project uses App Router (`app/` or `src/app/`) or Pages Router (`pages/` or `src/pages/`). Never mix Pages Router APIs (`getServerSideProps`, `next/head`, `next/router`) into App Router routes.
- **Next.js 14 caching model**: `fetch` and `GET` Route Handlers cache by default (`force-cache`) unless opted out.
- **Next.js 15 caching and async request model**: `fetch`, `GET` Route Handlers, and page segments in the Client Router Cache are uncached (`no-store`) by default; request APIs (`params`, `searchParams`, `cookies()`, `headers()`, `draftMode()`) are asynchronous and must be awaited.
- **Next.js 16 Cache Components (`cacheComponents: true` in `next.config.ts`)**: Routes and data reads execute dynamically at request time by default; nothing caches unless inside an explicit `'use cache'` scope paired with `cacheLife()` and `cacheTag()`. Legacy route segment configs (`dynamic`, `fetchCache`, `revalidate`) are replaced—wrap request-time work using `connection()` inside `<Suspense>`.
- **Server vs. Client Component boundaries**: React Server Components are the default. Push `'use client'` down to small interactive leaf components and serialize only the minimal fields rendered on the client—never pass full ORM records or server secrets across the RSC boundary.

## Rules

- **Eliminate request waterfalls**: Start independent server async operations before awaiting or combine them with `Promise.all()`, and stream slow subtrees behind `<Suspense fallback={...}>` instead of blocking the route shell.
- **Authenticate every Server Action**: Treat `'use server'` functions like public API endpoints—verify session/authorization and validate all inputs with a schema (e.g., Zod) inside the action rather than trusting client-supplied IDs or hidden fields.
- **Isolate request-scoped state**: Never store per-request user/auth data in module-level globals (leaks across concurrent requests); use `React.cache()` for per-request server deduplication.
- **Keep request APIs outside `'use cache'`**: Never call `cookies()` or `headers()` inside `'use cache'` or `unstable_cache`; read them outside and pass primitive values as function arguments so they become part of the cache key.
- **Guard browser APIs**: Never access `window`, `document`, or `localStorage` during render; move them into `useEffect` inside Client Components to prevent hydration mismatches.
- **Metadata and assets**: Use App Router `metadata` / `generateMetadata` (or `next/head` in Pages Router), `next/image` with explicit dimensions or `fill` + `sizes`, `next/font`, and `after()` for non-blocking post-response logging.

## Anti-Patterns

- **Assuming `fetch` caches by default in Next.js 15/16**: Blindly adding `cache: "no-store"` or `export const dynamic = "force-dynamic"` everywhere breaks Next.js 16 Cache Components and causes unnecessary server work—check `package.json` and `next.config.*` first.
- **Wrapping whole pages in `'use client'`**: Ships unnecessary JavaScript to the browser and blocks server-only resource access—extract only the interactive leaf.
- **Unauthenticated Server Actions**: Omitting session/permission checks or schema validation inside `'use server'` functions exposes unguarded mutation endpoints.
- **Browser APIs in Server Components or render**: Causes server `ReferenceError` crashes or React hydration mismatch warnings.

## Workflow

1. Inspect `package.json` (Next.js version), `next.config.*` (`cacheComponents`), and `app/` vs. `pages/` directory structure before editing.
2. Follow existing route, data-fetching, Server Action auth, and layout conventions in nearby files.
3. Run project typecheck (`npx tsc --noEmit`) and production build (`npm run build` or `pnpm build`) to catch Server/Client import leaks and prerender errors hidden in dev mode, plus relevant project tests.

## Examples

### Next.js 15+ Async Params and Streaming Suspense

```tsx
import { Suspense } from "react";

export default async function ProjectPage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main>
      <h1>Project {id}</h1>
      <Suspense fallback={<p>Loading activity...</p>}>
        <ActivityFeed projectId={id} />
      </Suspense>
    </main>
  );
}
```

### Next.js 16 Explicit 'use cache' Scope

```ts
import { cacheLife, cacheTag } from "next/cache";

export async function getCatalogSummary(orgId: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(`catalog-${orgId}`);
  return loadCatalogFromDb(orgId);
}
```

### Authenticated Server Action

```ts
"use server";
import { z } from "zod";

const UpdateTitleSchema = z.object({ id: z.string().min(1), title: z.string().min(1).max(120) });

export async function updateTitleAction(rawInput: unknown) {
  const session = await getAuthenticatedSession();
  if (!session) throw new Error("Unauthorized");
  const input = UpdateTitleSchema.parse(rawInput);
  return updateOwnedItem(session.userId, input.id, input.title);
}
```

## References
- Caching Matrix: references/caching-v15-v16.md (Next 14 vs 15 vs 16 caching defaults, async request APIs, `'use cache'`, and `browser-verification` after route/UI edits)
