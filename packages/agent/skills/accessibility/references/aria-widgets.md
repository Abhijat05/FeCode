# ARIA Widget & Keyboard Interaction Contracts

Reuse tested workspace primitives (Radix UI, React Aria, Headless UI, native `<dialog>`) whenever installed rather than hand-coding focus traps and ARIA state machines.

| Widget | Required Semantics & Roles | Required Keyboard Contract |
| :--- | :--- | :--- |
| **Modal Dialog** | `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, optional `aria-describedby` | Move focus inside on open; trap `Tab`/`Shift+Tab` inside modal; close on `Escape`; restore focus to trigger element on close. |
| **Tabs** | Container `role="tablist"`, buttons `role="tab"` + `aria-selected`, panels `role="tabpanel"` + `aria-labelledby` | `ArrowLeft` / `ArrowRight` (or `Up`/`Down` vertical) moves focus between tabs; `Home`/`End` jump; `Tab` enters active tabpanel. |
| **Disclosure / Accordion** | Native `<button aria-expanded="true|false" aria-controls="panel-id">` inside heading, controlling visible panel | `Enter` / `Space` toggles expanded state; panel stays out of tab order when collapsed (`hidden` or unmounted). |
| **Menu / Dropdown** | Trigger `aria-haspopup="menu"`, `aria-expanded`, `role="menu"`, items `role="menuitem"` | `Enter`/`Space`/`ArrowDown` opens & focuses first item; `ArrowUp`/`ArrowDown` cycles; `Escape` closes & restores trigger focus. |
| **Live Toast / Status** | Non-blocking info `role="status"` (`aria-live="polite"`); urgent form/error banner `role="alert"` | Never steal focus for non-blocking status toasts; provide keyboard-reachable dismiss button without auto-vanishing critical errors prematurely. |
| **Form Field** | Explicit `<label for>`, `aria-invalid="true"`, `aria-describedby` pointing to error text | Associate validation messages dynamically without relying solely on red outline or placeholder hints. |
