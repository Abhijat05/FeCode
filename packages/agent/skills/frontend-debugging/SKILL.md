---
name: frontend-debugging
description: >-
  Systematic root-cause diagnosis and minimal repair for broken UI rendering,
  CSS/layout defects, stale state, data mismatches, event failures, hydration
  warnings, and runtime console errors. Use when UI breaks, crashes, or renders
  stale state. Do not use for greenfield UI creation (use frontend-design) or
  non-mutating holistic audits (use ui-review).
license: MIT
category: frontend
version: 1.0.0
metadata:
  author: fecode
---

## When to use

- a UI component renders incorrectly, blanks out, or crashes
- a layout breaks at a specific viewport width or interactive state
- a button, form, or interactive control stops responding
- UI displays stale, missing, or incorrect data
- console errors, hydration warnings, or failed CSS rules appear

## When not to use

- purely backend API issues with no UI surface
- building new features from scratch (use `frontend-design`)
- holistic UI quality critiques without a specific bug (use `ui-review`)

## Instructions

- **Follow the diagnostic loop before editing**: `Symptom → Reproduce → Inspect → Isolate → Hypothesize → Minimal change → Verify → Re-check`. Never edit code just because it "looks suspicious" before isolating the failing condition.
- **Classify the defect category first**: Separate **Rendering** (conditional branch, key reset, mount error), **Styling/CSS** (box model, flex/grid `min-width: 0`, stacking context, specificity, `overflow` clipping), **State** (stale closure, duplicated state, skipped re-render), **Data** (API shape/loading/cache mismatch), **Event/Interaction** (handler binding, propagation, disabled/overlay interception), and **Environment** (build/env/SSR vs. client difference) before proposing a fix.
- **Ground investigation in FeCode tools**: Use `list_directory`, `search_files`, and `read_file` to inspect (1) the failing component, (2) parent props/context, (3) associated styles/tokens, (4) data fetch/store source, and (5) routing/config. Use `execute_command` to reproduce failing unit/component tests or build errors cleanly.
- **CSS and layout root-cause checks**: When diagnosing layout/visual bugs, inspect flex/grid `min-width: 0` defaults, `overflow: hidden` ancestors disabling `position: sticky`, isolated `z-index` stacking contexts (`transform`, `opacity < 1`, `filter`), `height: 100%` missing explicit parent height, and cascade specificity conflicts.
- **State and async data checks**: Verify whether the API/store actually returns updated data, whether state updates preserve reference immutability, whether derived values were wrongly copied into local state, and whether async loading/suspense boundaries complete before rendering.
- **Live browser output honesty**: Inspect browser console logs, network requests, or DOM styles only when a real browser tool (such as Playwright MCP) or test runner is actively executed—never fabricate console output or browser state from code reading alone.

## Rules

- **State a concrete hypothesis before editing**: Identify the exact cause ("X fails because Y, fixed by Z") from inspected code or failing test output before modifying files.
- **Apply minimal, surgical edits**: Fix the underlying root cause rather than refactoring an entire component, adding `!important` CSS overrides, or swallowing errors in empty `try/catch` blocks.
- **Never weaken checks to pass**: Do not disable TypeScript rules, ESLint checks, or test assertions to hide a symptom.
- **Verify regressions and adjacent states**: After fixing, reproduce the original failing condition (via tests/build or live check) and inspect neighboring states and callers that share the modified code.

## Workflow

1. Define the exact symptom (expected vs. observed behavior, trigger condition, intermittent vs. deterministic).
2. Establish a reproducible failing case using existing tests, build checks (`execute_command`), or live browser inspection if available.
3. Inspect the component, parent props/state, styles, and data source using `list_directory`, `search_files`, and `read_file`.
4. Classify the failure mode (Rendering / CSS / State / Data / Event / Environment) and state a concrete root-cause hypothesis.
5. Apply the smallest targeted edit fixing the root cause.
6. Verify the original failure passes, run relevant project tests/typecheck/lint, and check adjacent UI states for regressions.

## Anti-Patterns

- **Shotgun multi-file edits**: Changing styles, state, and data layers simultaneously hides which change fixed or broke behavior.
- **Masking symptoms with CSS or error suppression**: Slapping `overflow: hidden` on parents, `z-index: 99999` on overlays, or `try/catch` without diagnosing the cause.
- **Optimistic assumptions without reading callers/data**: Guessing an API response shape or prop contract without calling `read_file`.
- **Unverified claims of browser checks**: Reporting console/DOM inspection results when no browser or test tool was run.

## Examples

### Flex Child Overflow Diagnosis

```text
Wrong: Parent is scrolling horizontally, so add `overflow-x: hidden` on `.container`.
Right: Inspect `.container` children -> flex item lacks `min-width: 0`, blocking text wrap/truncation -> add `min-width: 0` on the flex child.
```

### Stale Profile Name Classification

```text
Symptom: Profile header still shows old name after update.
Check in order: (1) API/mutation response payload, (2) cache/store invalidation, (3) component re-render trigger vs. prop copied into `useState` instead of derived during render.
```

## References
- CSS & Hydration Traps: references/css-layout-traps.md (Flex/Grid `min-width: 0`, `position: sticky`, stacking contexts, and SSR hydration mismatches; activate `browser-verification` for live console/network captures)
