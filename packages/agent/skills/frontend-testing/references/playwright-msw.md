# Vitest / RTL / MSW & Playwright Testing Patterns

## 1. Accessible Locator Priority (RTL & Playwright)
1. `getByRole("button", { name: /save changes/i })` / `getByRole("textbox", ...)` / `getByRole("heading", ...)`
2. `getByLabelText(...)` (RTL) / `getByLabel(...)` (Playwright) for form controls
3. `getByPlaceholderText(...)` / `getByText(...)` for non-interactive copy
4. `getByTestId(...)` strictly as a last resort when no accessible role/label exists

## 2. Async Interaction Rules
- **Vitest + RTL:** Always initialize `const user = userEvent.setup()` and `await user.click(...)` / `await user.type(...)`. Await asynchronous UI appearance via `await screen.findByRole(...)` or `await waitFor(...)`.
- **MSW (Mock Service Worker):** Intercept HTTP requests with `setupServer(...handlers)` at the network boundary instead of mocking React Query/fetch internals; reset handlers via `server.resetHandlers()` in `afterEach`.
- **Playwright:** Never use `page.waitForTimeout(...)`. Use auto-retrying web-first assertions (`await expect(locator).toBeVisible()`, `await expect(page).toHaveURL(...)`). Isolate authenticated state cleanly via Playwright `storageState` fixtures instead of re-logging in through UI forms on every test.

## 3. Clean Test Hygiene
- Test **disabled**, **loading**, **validation error**, and **network error** states alongside the happy path.
- Keep `vi.restoreAllMocks()` / fake-timer cleanup (`vi.useRealTimers()`) in `afterEach` so failures never leak across test files.
