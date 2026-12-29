---
name: frontend-security
description: >-
  Audit and harden client-side and fullstack-frontend security boundaries including
  XSS sinks, URL scheme injection, Server Action authentication parity, CSRF/CORS/cookie
  flags, client-bundle secret leaks, and React/Next.js RSC serialization patches.
  Use when handling user HTML/markdown, auth tokens in the browser, Server Actions,
  file uploads, CSP headers, or security reviews of web apps. Do not use for pure visual
  styling (use frontend-design) or backend-only database infrastructure.
license: MIT
metadata:
  author: fecode
  category: security
  version: "1.0.0"
---

# Frontend Security Hardening

## When to use
- Auditing client components, rich-text/HTML rendering, iframe sandboxing, or redirect parameters
- Securing Next.js Server Actions, BFF Route Handlers, session cookies, and CSP headers
- Checking browser bundles for leaked private environment keys or vulnerable RSC versions

## When not to use
- Backend database query tuning or unrelated infrastructure security
- Pure visual layout, typography, or animation changes (use `frontend-design` or `css`)

## Instructions

### 1. Inspect Project Auth & Rendering Boundaries
- Inspect `package.json`, `next.config.*`, and existing auth helpers via `read_file` and `search_files` before editing security-sensitive flows.

### 2. Server Action & BFF Authorization Parity
- Treat every Next.js Server Action (`'use server'`) and Route Handler as a public HTTP endpoint: enforce authentication, resource ownership checks, and strict schema validation (e.g., Zod) on every invocation — never rely solely on UI-hidden buttons or client-supplied IDs.
- Verify `react`, `react-dom`, and `next` patch versions when working with Server Components / Server Actions (protecting against critical RSC serialization vulnerabilities such as `CVE-2025-55182` patched in React `19.0.1`, `19.1.2`, `19.2.1+`).

### 3. Prevent XSS, URL Injection & Open Redirects
- Avoid `dangerouslySetInnerHTML`, `v-html`, and `{@html}`; when rendering untrusted Markdown/HTML is required, sanitize strictly with an allowlist sanitizer (such as DOMPurify with strict profile) or render via structured Markdown AST components.
- Validate user-supplied `href` / `src` / redirect targets to allow only safe protocols (`https:`, `http:`, `mailto:`, or validated same-origin relative paths starting with `/` and not `//`), rejecting `javascript:`, `vbscript:`, and `data:text/html`.

### 4. Client Bundle Secret Hygiene & Session Storage
- Never reference private keys (`API_SECRET`, DB URLs, signing keys) inside Client Components or expose them via `NEXT_PUBLIC_*` / `VITE_*` / `PUBLIC_*` client prefixes.
- Prefer `HttpOnly`, `Secure`, `SameSite=Lax|Strict` cookies managed by the server over storing long-lived session tokens or refresh credentials in `localStorage`.

## Workflow
1. Search affected files (`search_files`) for sinks (`dangerouslySetInnerHTML`, `v-html`, `{@html}`, `eval`, `innerHTML`, `NEXT_PUBLIC_`, `'use server'`).
2. Verify authentication, validation, and sanitization on every data ingress and sink.
3. Run static analysis / tests and confirm CSP/security headers work without breaking app flows.

## Rules
- Never trust client-provided user IDs, roles, prices, or authorization flags inside Server Actions.
- Never log raw authorization tokens, session cookies, or private credentials to `console` or client telemetry.
- Validate redirect URLs strictly against same-origin paths or explicit allowlists.

## Anti-Patterns
- Checking authentication only in Next.js middleware (`middleware.ts` / layout) without re-verifying inside Server Actions or API routes.
- Exposing server-only tokens under `VITE_` / `NEXT_PUBLIC_` variables so the client can read them.
- Unsafely embedding JSON into inline `<script>` tags without escaping `</script>` and `<` characters.

## Examples

### Validate Server Action Auth & Input Before Mutating
```ts
"use server";
import { z } from "zod";
import { requireCurrentUser } from "@/lib/auth";

const UpdateProfileSchema = z.object({ displayName: z.string().min(1).max(80) });

export async function updateProfile(rawInput: unknown) {
  const user = await requireCurrentUser();
  const parsed = UpdateProfileSchema.safeParse(rawInput);
  if (!parsed.success) throw new Error("Invalid profile input");
  await db.user.update({ where: { id: user.id }, data: { displayName: parsed.data.displayName } });
}
```
