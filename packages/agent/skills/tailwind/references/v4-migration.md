# Tailwind CSS v3 to v4 Utility & Config Migration Matrix

## Configuration & CSS Entrypoint
- **Entry directive:** `@tailwind base; @tailwind components; @tailwind utilities;` (v3) -> `@import "tailwindcss";` (v4).
- **Theme tokens:** `tailwind.config.js` `theme.extend` (v3) -> CSS `@theme { --color-brand: ...; --font-sans: ...; }` generating both `--*` CSS custom properties and utility classes automatically.
- **Class-based dark mode:** `darkMode: "class"` in JS (v3) -> `@custom-variant dark (&:where(.dark, .dark *));` in CSS (v4).
- **Important modifier:** Leading `!flex` (v3) -> Trailing `flex!` (v4).
- **CSS variables in arbitrary values:** `bg-[--brand]` (v3) -> `bg-(--brand)` syntax supported cleanly in v4.

## Renamed Utilities Table (v3 -> v4)

| v3 Utility | v4 Replacement | Reason |
| :--- | :--- | :--- |
| `shadow-sm` | `shadow-xs` | Scale shifted (`shadow` became `shadow-sm`) |
| `shadow` | `shadow-sm` | Explicit size suffix |
| `rounded-sm` | `rounded-xs` | Consistent `xs/sm/md/lg` steps |
| `blur-sm` | `blur-xs` | Consistent blur scale |
| `ring` (default 3px) | `ring-3` | `ring` defaults to 1px in v4 |
| `outline-none` | `outline-hidden` | Keeps forced-colors outline visible (`outline-none` sets `outline-style: none`) |
| `bg-gradient-to-r` | `bg-linear-to-r` | Supports `bg-linear-*`, `bg-radial-*`, `bg-conic-*` |
| `overflow-ellipsis` | `text-ellipsis` | Standardized naming |
| `decoration-slice` | `box-decoration-slice` | Explicit CSS property alignment |

## Border & Ring Default Color Shifts (v4)
- In v3, bare `border` defaulted to `gray-200` and bare `ring` defaulted to `blue-500`.
- In v4, bare `border` defaults to `currentColor` and `ring` defaults to `1px currentColor`. Always verify explicit border/ring color tokens (`border-zinc-200`, `ring-blue-500`) on v4 projects!
