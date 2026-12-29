---
name: browser-verification
description: >-
  Verify live frontend UI changes in a real headless browser by booting the local
  dev server, capturing accessibility snapshots and screenshots, checking desktop
  and mobile viewports for overflow, testing interactive user flows, and auditing
  browser console errors and failed network requests.
  Use after implementing UI features, fixing visual, layout, or hydration bugs, or
  running a live UI review. Do not use for headless unit-test execution without a
  browser (use frontend-testing) or backend-only edits without a web surface.
license: MIT
compatibility: Playwright MCP (@playwright/mcp) or Node.js 20+ with Playwright
metadata:
  author: fecode
  category: verification
  version: "1.0.0"
  capabilities: "browser,shell"
---

# Browser Verification

## When to use
- Verifying rendered layout, visual hierarchy, contrast, and responsive behavior after UI edits
- Checking desktop (`1280x800`) and mobile (`375x812`) viewports for horizontal overflow or clipping
- Confirming interactive flows, form submissions, modals, focus management, and hydration succeed in a real browser
- Auditing runtime console errors, uncaught page exceptions, and failed 4xx/5xx network requests

## When not to use
- Pure unit tests or mock-DOM tests with Vitest/Jest/Testing Library (use `frontend-testing`)
- Static code edits with no runnable web server or HTML entry point

## Instructions

### Decision Tree: Choose Verification Path
1. **Check available tools first (`list_directory`, `read_file` on `package.json`, and `/mcp` tools):**
   - If Playwright MCP tools (`mcp__playwright__browser_snapshot`, `mcp__playwright__browser_navigate`, `mcp__playwright__browser_console_messages`) are registered, prefer **Path A (Playwright MCP)**.
   - Otherwise, if `@playwright/test` or `playwright` is installed in `package.json`, use **Path B (`scripts/with-server.mjs`)** via `execute_command`.
   - If neither Playwright MCP nor local Playwright is available, report clearly that live browser verification could not run and fall back to build/test verification — never fabricate browser snapshots or console logs.
2. **Verify server ownership before navigating:**
   - Never assume an existing process on `localhost:3000` or `localhost:5173` belongs to the current workspace.
   - When booting a local dev server, resolve the bundled helper path from `<skill_content>`'s `base_dir` attribute (`<skill_base_dir>/scripts/with-server.mjs`). Run `node <skill_base_dir>/scripts/with-server.mjs --help` once if flags need confirmation.

### Path A: Playwright MCP Reconnaissance-Then-Action
1. **Navigate and Wait:** Call `mcp__playwright__browser_navigate` to the verified local URL and wait for a visible ready marker via `mcp__playwright__browser_wait_for` rather than relying solely on `networkidle`.
2. **Capture Accessibility Tree:** Call `mcp__playwright__browser_snapshot` to inspect the semantic structure and locate exact element refs before interacting.
3. **Exercise Primary User Flows:** Run key interactions (`mcp__playwright__browser_click`, `mcp__playwright__browser_fill_form`, `mcp__playwright__browser_press_key`) and re-capture `mcp__playwright__browser_snapshot` to verify state changes.
4. **Audit Console & Network:** Run `mcp__playwright__browser_console_messages` and `mcp__playwright__browser_network_requests` to catch hydration mismatches, runtime errors, and 4xx/5xx responses.
5. **Viewport & Overflow Check:** Resize to mobile (`375x812`) and desktop (`1280x800`), capture screenshots via `mcp__playwright__browser_take_screenshot`, and verify `scrollWidth <= innerWidth` with no clipped controls.
6. **Clean Up:** Close the browser context when finished.

### Path B: Managed Server Verification (`scripts/with-server.mjs`)
Run a single bounded `execute_command` call using `node`:
- `node <skill_base_dir>/scripts/with-server.mjs --cwd . --port 5173 --server npm run dev -- npx playwright test`

## Workflow
1. Inspect `package.json` to confirm dev/preview command, port, and Playwright availability.
2. Determine whether Playwright MCP tools are connected (Path A) or local Playwright + `with-server.mjs` applies (Path B).
3. Verify the target page at `1280x800` and `375x812`, testing interactive paths and capturing console/network diagnostics.
4. Produce the required Walkthrough summary citing exact observed URLs, interactions, console error counts, and any untested paths.

## Rules
- Never fabricate screenshot, snapshot, console, or network results if the browser or server failed to start.
- Never restrict verification checks solely to HTTP 200 status when DOM interaction or console errors can be inspected.
- Keep `browser_evaluate` strictly scoped to trusted localhost origins started or verified for the current workspace.
- In `plan` mode or forked audits, only invoke read-only inspection tools (`browser_snapshot`, `browser_console_messages`, `browser_network_requests`, `browser_take_screenshot`, `browser_wait_for`) after explicit user approval.

## Anti-Patterns
- Guessing `localhost:3000` belongs to the workspace without checking `package.json` or starting a dedicated server.
- Leaving background dev servers orphaned after tests fail (always use `with-server.mjs` process-tree cleanup).
- Declaring UI fixed based solely on clean TypeScript compilation without rendering in a browser when live tooling exists.

## Examples

### Boot Vite Dev Server and Run Playwright Spec Safely
```bash
node /path/to/skills/browser-verification/scripts/with-server.mjs \
  --cwd . \
  --port 5173 \
  --server npm run dev -- --port 5173 \
  -- npx playwright test tests/home.spec.ts
```

## References
- Server Wrapper Script: scripts/with-server.mjs (Zero-dependency preflight port check, crash detection, and process-tree teardown)
