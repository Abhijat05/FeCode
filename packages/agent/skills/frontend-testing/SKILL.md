---
name: frontend-testing
description: >-
  Frontend testing strategy and patterns for Vitest, Jest, React Testing Library,
  MSW, and Playwright E2E—covering resilient accessible locators, async assertions,
  network-boundary mocking, storageState, and failure triage. Use when writing or
  fixing UI test files. Do not use for ad-hoc live browser walkthroughs (use browser-verification).
license: MIT
category: testing
version: 2.2.0
paths:
  - "**/*.test.*"
  - "**/*.spec.*"
  - "**/playwright.config.*"
  - "**/vitest.config.*"
metadata:
  author: fecode
---

## When to use

- writing or updating unit, component, integration, or E2E frontend tests
- choosing between Vitest/RTL and Playwright test coverage
- mocking network requests cleanly or fixing flaky async UI tests
- diagnosing and repairing failing frontend test suites

## When not to use

- live ad-hoc manual browser walkthroughs unrelated to writing test files
- backend-only database tests with no frontend components or user flows

## Instructions

- **Inspect `package.json` and test setup first**: Identify existing test runners (Vitest, Jest, Playwright, Cypress), DOM test utilities (Testing Library), mocking helpers (MSW), and npm scripts before writing tests—never introduce a second test framework unless asked.
- **Choose the right test layer**: Use **unit tests** for pure utilities/reducers/parsers; use **component integration tests** (Vitest/Jest + Testing Library + MSW at the network boundary) for UI state transitions, validation, loading/error/empty states, and accessibility behavior; reserve **E2E tests** (Playwright) for critical cross-page journeys, auth (`storageState`), routing, and real browser layout/hydration behavior.
- **Resilient locator priority**: Query elements the way users find them—(1) `getByRole` (with `{ name: /.../i }`), (2) `getByLabelText` / `getByPlaceholderText`, (3) `getByText`, and only fall back to `getByTestId` when no semantic role/label exists; never select by fragile CSS utility classes or deep DOM nesting.
- **Async UI and web-first assertions**: Never use fixed `sleep`/`setTimeout` waits or immediate sync assertions for async updates; use RTL `findBy*` / `waitFor` with `userEvent` (not raw `fireEvent` when user interaction matters) and Playwright auto-retrying web-first assertions (`await expect(locator).toBeVisible()`).
- **Clean mocking boundaries**: Mock at the external boundary (HTTP via MSW or `vi.fn` service ports) instead of mocking child UI components; test real rendered component integration including error, loading, disabled, and retry paths.

## Rules

- **Test observable behavior, not implementation internals**: Assert on visible text, roles, ARIA states (`aria-expanded`, `aria-invalid`), form submission payloads, and disabled/loading UI—never internal state variable names or private hook counts.
- **Never weaken or skip failing assertions**: When a test fails, determine whether production code or test assumptions broke, fix the root cause, and never replace assertions with loose checks or `.skip` to make CI green.
- **Isolate shared state across tests**: Reset mocks, fake timers, and Playwright `storageState` / contexts between tests so suites remain order-independent.
- **Run targeted tests fast, then broader suite**: Run the specific test file via `execute_command` during iteration, then run the project's full test/typecheck verification before completing.

## Workflow

1. Inspect `package.json`, test configs (`vitest.config.*`, `playwright.config.*`), and neighboring `*.test.*` files for local helpers and conventions.
2. Decide the narrowest effective layer (unit, RTL component + MSW, or Playwright E2E) covering happy path, validation/error, loading, and edge states.
3. Author deterministic tests using accessible role/label locators and auto-retrying async assertions.
4. Run the targeted test file, fix any root-cause issues without weakening assertions, and run the broader suite + typecheck.

## Anti-Patterns

- **CSS selector / DOM hierarchy queries**: `container.querySelector('.btn > span')` breaks on minor markup/styling refactors—use `getByRole`.
- **Hardcoded timeouts (`waitForTimeout(500)`)**: Slows suites and flakes on CI—use `findBy*`, `waitFor`, or Playwright web-first assertions.
- **Mocking child components**: Lets tests pass while parent-child props and event integration fail in production.
- **Silencing failures by editing assertions**: Masks real regressions.

## Examples

### Component Form Test with Testing Library (Accessible Locators & Async UI)

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

it("shows validation error and disables submit while saving", async () => {
  const user = userEvent.setup();
  render(<ProfileForm onSave={vi.fn()} />);

  await user.click(screen.getByRole("button", { name: /save changes/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/name is required/i);
});
```

### Playwright Web-First Assertion

```ts
await page.getByRole("button", { name: /create project/i }).click();
await expect(page.getByRole("heading", { name: /project dashboard/i })).toBeVisible();
```

## References
- Testing Patterns: references/playwright-msw.md (Accessible role query priority, RTL + MSW boundary setup, and Playwright web-first assertions)
