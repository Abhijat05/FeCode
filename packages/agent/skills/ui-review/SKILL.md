---
name: ui-review
description: >-
  Structured, non-mutating UI critique and product audit across visual hierarchy,
  layout, typography, color contrast, component reuse, responsive behavior,
  interaction states, accessibility, interface copy, and generic AI templates.
  Use when evaluating or auditing an existing UI without modifying files. Do not
  use to implement new screens (use frontend-design) or edit layout code directly.
license: MIT
category: frontend
version: 1.0.0
context: fork
allowed-tools:
  - read_file
  - search_files
  - list_directory
  - mcp__playwright__browser_snapshot
  - mcp__playwright__browser_console_messages
  - mcp__playwright__browser_network_requests
  - mcp__playwright__browser_take_screenshot
metadata:
  author: fecode
---

## When to use

- reviewing or auditing an existing UI page, flow, or component
- evaluating interface usability and hierarchy before a redesign or polish pass
- assessing a newly implemented UI against product intent
- producing a prioritized list of UI findings without editing code

## When not to use

- building or redesigning UI from scratch (use `frontend-design`)
- debugging a specific broken runtime bug or crash (use `frontend-debugging`)
- implementing responsive layout fixes (use `responsive-design`)

## Instructions

- **Review as a product, not just code**: Before critiquing visuals, establish what the interface is for, who uses it, what primary task they must accomplish, and what hierarchy serves that task.
- **Visual hierarchy and spatial composition**: Evaluate primary action clarity, information priority, heading/body/label differentiation, grid alignment, grouping proximity, container width (`55–80ch` for reading copy), density match, and vertical rhythm.
- **Typography and color**: Check readability at 100% zoom, line-height/measure, weight discipline, semantic color consistency (action/success/warning/error), surface depth hierarchy, WCAG AA text contrast, dark-mode semantics, and design-token adherence vs. arbitrary hex overrides.
- **Components and responsive behavior**: Audit primitive reuse (`Button`, `Card`, `Input`) vs. duplicate custom variants, unnecessary abstraction, layout resilience at `375px` and intermediate widths, horizontal overflow, wide-screen max-width constraints, mobile navigation, and long-content wrapping/truncation.
- **Interaction states, accessibility, and copy**: Verify every control covers `hover`, `focus-visible`, `active`, `disabled`, `loading`, `error`, `success`, and `empty` states; verify native `<button>`/`<a>` semantics, keyboard reachability, labels, and non-color-only state cues; evaluate specific actionable copy vs. vague labels ("Submit", "Click here") and placeholder leaks.
- **Visual genericness check**: Flag mechanical template defaults—nested card-in-card wrappers, uniform rounded SaaS cards, decorative gradients/glassmorphism/blobs, hero-two-button boilerplate, or icon-stuffed bento grids—only when they fail to serve the product.

## Rules

- **Do not edit files during review**: Produce structured findings first; only modify code if the user explicitly requests fixes afterward.
- **Prioritize strictly by user impact**: Classify findings as **Critical** (blocks primary task, inaccessible control, unreadable contrast, layout collapse), **High** (missing interaction states, confusing hierarchy, broken mobile nav), **Medium** (spacing/token drift, missing empty states, minor type inconsistency), or **Low** (copy polish, hover/alignment micro-tweaks).
- **Ground every finding in observed code or rendered output**: Specify **Issue**, **Location** (exact inspected file/component, or component area if unread—never invent paths), **Why it matters** (user impact), and **Suggested direction**.
- **Separate functional defects from personal aesthetic taste**: Never flag deliberate design choices as bugs unless they break consistency, usability, or product fit.
- **Pair deep audits appropriately**: Cross-reference `accessibility` for deep ARIA/keyboard audits and `responsive-design` for viewport mechanics rather than bloating findings with generic checklists.

## Workflow

1. Understand the product context, target users, and primary task for the screen or component under review.
2. Inspect the project's design tokens, stylesheets, and shared UI primitives (`read_file`, `search_files`) plus rendered output if a live browser tool is connected.
3. Evaluate all ten review areas (hierarchy, layout, typography, color, components, responsive behavior, interaction states, accessibility basics, content quality, visual genericness).
4. Filter out personal-preference nitpicks, rank findings strictly as Critical / High / Medium / Low, and output the structured report without editing files.

## Anti-Patterns

- **Editing files unasked during a review**: Violates read-only audit expectations—report findings and let the user approve changes.
- **Inflating every issue to Critical**: Dilutes triage; reserve Critical for blocked tasks, broken forms, or severe contrast/accessibility failures.
- **Fabricating file paths or line numbers**: Only cite paths and symbols verified through tool inspection.
- **Generic, non-actionable feedback**: Avoid "improve visual hierarchy"; name the exact competing actions or broken token scale.
- **Recommending a full rewrite for a targeted polish pass**: Respect existing product scope.

## Examples

### Grounded Hierarchy & Consistency Findings

```text
[High] Competing primary/destructive action weight
- Issue: "Export" and "Delete" buttons share identical solid fill styling.
- Location: src/components/ProjectHeader.tsx (action toolbar)
- Why it matters: Users scanning quickly may trigger a destructive deletion accidentally.
- Suggested direction: Demote "Delete" to an outline/ghost destructive variant and keep "Export" primary.

[Medium] Card border-radius token drift
- Issue: Summary cards use `rounded-3xl` (24px) while sibling panels and inputs use `rounded-lg` (8px).
- Location: src/pages/BillingOverview.tsx
- Why it matters: Creates visual fragmentation against the established design system.
- Suggested direction: Align summary cards to the shared Card component radius (`8px`).
```

## References
- Review Rubric: references/review-rubric.md (Detailed 10-area review criteria and severity calibration; pair with Playwright read-only snapshots when a live app runs)
