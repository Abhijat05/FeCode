# UI Review 10-Area Rubric & Severity Calibration

## Severity Rubric
- **Critical:** Blocks the user's primary workflow, breaks a core submission/navigation path, exposes severe WCAG contrast failure (`< 3:1`), leaves keyboard users trapped or stranded without focusable controls, or causes severe horizontal/clipped collapse on mobile/desktop.
- **High:** Missing essential interactive states (`loading`, `error`, `disabled`, `focus-visible`), misleading visual hierarchy between destructive and safe CTAs, broken mobile navigation disclosure, or inconsistent design-system controls causing user hesitation.
- **Medium:** Spacing/radius/token drift across sibling views, missing empty-state guidance, awkward long-text truncation, or mild alignment jitter.
- **Low:** Minor microcopy clarity improvements, micro-spacing polish, or optional hover refinement.

## 10 Inspection Areas
1. **Product Intent & Hierarchy:** Can a first-time user identify the primary screen goal and primary CTA within 2 seconds?
2. **Spatial Composition & Density:** Consistent `4px`/`8px` rhythm, proximity grouping, and `55–80ch` measure for prose.
3. **Typography:** Legible `14px–16px` body text, distinct scale across title/section/body/meta, tabular numbers where numeric comparison matters.
4. **Color & Surface Contrast:** Semantic color roles (action vs destructive vs neutral status), non-flat dark surfaces, WCAG AA contrast (`4.5:1` / `3:1`).
5. **Component Discipline:** Reuse of workspace primitives rather than forked one-off card/button variations.
6. **Responsive Resilience:** Layout holds cleanly at `375px`, `768px`, and `1280px` with zero unwanted document horizontal overflow (`scrollWidth <= innerWidth`).
7. **Complete Interaction States:** Verify `hover`, `focus-visible`, `active`, `disabled`, `loading`, `error`, `success`, and `empty`.
8. **Keyboard & Accessibility Basics:** Native `<button>` / `<a href>` semantics, visible focus rings, form `<label>` + `aria-describedby` errors, non-color status cues.
9. **Copy & Content Realism:** Specific verb-led CTAs ("Save changes" not "Submit"), realistic truncation/wrapping for long titles/emails/names.
10. **Visual Genericness Check:** Flag decorative template clutter (card-inside-card nesting, glowing blobs, arbitrary metric counters) only when it weakens usability or clarity.
