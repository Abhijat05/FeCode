# Visual Direction Recipes

Match the direction to the product domain and audience rather than applying one house style everywhere. Keep every custom system within 4–6 semantic surface/ink tokens plus 1–2 accents meeting WCAG AA contrast (`>= 4.5:1` body, `>= 3:1` large text and UI controls).

## 1. Utilitarian Precision (Productivity, B2B Workflows, Internal Tools)
- **Palette:** Cool neutral canvas (`#F8FAFC` / `#0F172A` dark), crisp elevated panel (`#FFFFFF` / `#1E293B`), subtle hairline borders (`1px`), single high-contrast primary blue/teal accent.
- **Typography:** Clean geometric or neo-grotesque sans paired with tabular lining figures (`font-variant-numeric: tabular-nums`) for tables and metrics.
- **Spacing & Radius:** Compact-to-medium rhythm (`4px` / `8px` grid), modest `6px–8px` radii, flat elevation relying on hairline borders rather than drop shadows.

## 2. Editorial Clarity (Publishing, Documentation, Knowledge Work)
- **Palette:** High-contrast ink on warm paper or clean off-white canvas (`#FCFBF9` / `#161615`), muted secondary ink for metadata, restrained burgundy/cobalt accent restricted to interactive links and active states.
- **Typography:** High-character serif or humanist sans for display headings (`1.1–1.25` leading, subtle negative tracking on large display) paired with comfortable `60–70ch` body measure at `1.6` line-height.
- **Composition:** Asymmetric two-column index + reading rail, generous top-level vertical whitespace separating sections without card wrappers.

## 3. Technical / Developer Tool (APIs, Observability, Dev Dashboards)
- **Palette:** Neutral graphite/slate surfaces (`#0B0D11` / `#12151C` dark or clean studio light `#FAFAFB`), high-clarity semantic status tokens (emerald ok, amber warn, crimson error), monospace strictly scoped to CLI snippets, logs, hashes, and timings.
- **Composition:** Dense information hierarchy using alignment grids, crisp tabular columns, subtle hover highlighting, and clear keyboard shortcut hints (`kbd`).

## 4. Consumer Commerce & Showcase (Marketing, Catalogs, Editorial Launches)
- **Palette:** Intentional brand surface + neutral secondary layer (`#FFFFFF`, `#F4F4F5`), single decisive action color for add-to-cart / primary CTA; reserve saturated gradients only when core to the product identity.
- **Typography & Focal Anchor:** Single hero image or live interactive demo above the fold with one clear headline and primary CTA (avoid competing hero button clusters).

## 5. Tactile Minimal / Consumer SaaS (Mobile-First, Wellness, Media)
- **Palette:** Soft tonal depth separation (surface layers differing subtly in lightness rather than heavy borders), clear focus rings (`2px` offset), rounded `10px–16px` interactive controls matching friendly consumer copy.
- **Motion:** Single orchestrated transition on view enter (`180–240ms cubic-bezier(0.22, 1, 0.36, 1)`) and crisp `120ms` press/hover feedback, disabled cleanly under `@media (prefers-reduced-motion: reduce)`.
