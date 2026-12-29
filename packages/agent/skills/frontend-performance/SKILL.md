---
name: frontend-performance
description: >-
  Impact-ordered frontend performance optimization and bottleneck diagnosis targeting
  Core Web Vitals (LCP <= 2.5s, INP <= 200ms, CLS <= 0.1), request waterfalls,
  bundle splitting, hydration, and main-thread rendering. Use when diagnosing slow
  loads, large bundles, interaction jank, or layout shifts. Do not use for non-latency bugs.
license: MIT
category: frontend
version: 2.2.0
metadata:
  author: fecode
---

## When to use

- diagnosing slow page loads, sluggish interactions, or high Core Web Vitals (LCP, INP, CLS)
- optimizing JavaScript bundle size, code splitting, or barrel-file imports
- eliminating sequential data/request waterfalls
- fixing scroll/input jank, layout shifts, or main-thread long tasks

## When not to use

- correctness bugs unrelated to latency, bundle size, or frame rate (use `frontend-debugging`)
- general component refactoring when no performance bottleneck exists

## Instructions

- **Inspect project `package.json` and build tooling first**: Check existing bundle analyzers, Vite/Next/Webpack build output, Lighthouse configs, and runtime setup before proposing changes; never add dependencies or rewrite build tools unasked.
- **Core Web Vitals targets**: Optimize toward user-centric thresholds—**LCP `<= 2.5s`** (hero asset/server response), **INP `<= 200ms`** (event handler & main-thread responsiveness), and **CLS `<= 0.1`** (explicit media/slot dimensions and stable layout).
- **CRITICAL — Eliminate request waterfalls & excess bundle JS first**: Parallelize independent fetches (`Promise.all`), lift fetches above child waterfalls, replace barrel-file re-export imports with direct submodule imports where tree-shaking misses, code-split heavy off-screen routes/editors (`lazy` / `dynamic`), and audit large client dependencies.
- **HIGH — Optimize LCP assets, fonts, and server payloads**: Eagerly load above-the-fold hero images (`fetchpriority="high"` when appropriate, modern WebP/AVIF, explicit `width`/`height` + `sizes` to prevent CLS), never lazy-load the LCP hero image, subset web fonts with `font-display: swap`, and minimize serialized RSC/SSR JSON payloads.
- **MEDIUM — Reduce main-thread blocking and DOM churn**: Virtualize large lists/tables (avoid rendering thousands of DOM nodes), avoid synchronous layout thrashing (batch DOM reads before writes), debounce/throttle high-frequency scroll/resize work, and defer non-critical third-party scripts.

## Rules

- **Follow `MEASURE → IDENTIFY → CHANGE → VERIFY`**: Never apply speculative optimizations without profiling, network/bundle evidence, or build-size metrics.
- **Avoid premature memoization**: Do not blanket components in `useMemo`/`useCallback`/`React.memo` unless profiling shows a costly subtree re-render; React Compiler handles routine memoization when enabled.
- **Do not lazy-load above-the-fold content**: Only defer offscreen images (`loading="lazy"`) and secondary below-the-fold panels.
- **Never fabricate benchmarks**: Report only observed build bundle sizes, test timings, or executed profiling/Lighthouse output.

## Workflow

1. Inspect `package.json`, bundler configuration, and build output to establish baseline bundle sizes and performance tooling.
2. Identify the primary symptom and rank candidate bottlenecks by impact (Waterfalls → Bundle/Client JS → Server/LCP Assets → Main-thread/DOM work).
3. Apply the smallest targeted optimization (parallelize I/O, split heavy chunks, size media, virtualize list).
4. Verify improvements via actual build output, bundle diff, tests, or executed profiling/Lighthouse metrics.

## Anti-Patterns

- **Optimizing without measurement**: Adding complexity or caches without proving where time or bytes are spent.
- **Lazy-loading the LCP hero image or shell**: Delays initial paint and regresses LCP directly.
- **Interleaved DOM reads and writes**: Reading `offsetHeight`/`getBoundingClientRect()` inside write loops triggers forced synchronous layout reflow.
- **Barrel imports pulling entire icon/utility suites**: Importing `from "@/components"` or giant icon index files when direct paths keep bundles small.

## Examples

### Eliminating Sequential Fetch Waterfall

Bad:
```ts
const user = await fetchUser(id);
const projects = await fetchProjects(id);
```

Better:
```ts
const [user, projects] = await Promise.all([fetchUser(id), fetchProjects(id)]);
```

### Preventing CLS and Delay on Hero Media

```tsx
<img src="/hero.avif" width={1200} height={630} fetchPriority="high" alt="Dashboard overview" />
```
