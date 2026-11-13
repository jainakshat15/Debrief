# Plan 02 — Design system (agent F2)

Build a themeable design system and the app shells. No data fetching, no imports from `src/lib/*` server code,
`src/features/*` or `src/db/*` (shells take nav items and user info as props). Read `docs/conventions.md` and the
Next.js 16 docs in `node_modules/next/dist/docs/` for anything version-specific (fonts, metadata, CSS).

Reference look and behaviour: the prototype (`../prototype/admin.html`, `../prototype/participant.html`,
tokens in `../prototype/src/base.css`, phone layer in `../prototype/src/css/mobile.css`, info tips in
`../prototype/src/css/help.css`). Keep its calm teal "classroom" feel, but make it a proper system.

## Tokens and themes (`src/app/globals.css`, `src/components/ui/theme/*`)
- Tailwind v4 `@theme` mapped to CSS variables. Semantic tokens only: surfaces (`bg`, `surface`, `surface-2`,
  `overlay`), ink (`ink`, `ink-2`, `ink-3`, `ink-inverse`), lines (`line`, `line-strong`), `accent` (+ `-soft`,
  `-ink`, `-contrast`), status (`success`, `warning`, `danger`, `info` each with `-soft`), data categorical palette (6),
  radii, shadows, spacing scale, type scale (display, h1–h4, body, small, caption), motion durations, z-index layers,
  focus ring.
- Themes: `light`, `dark` and `system` (`data-theme` on `<html>`, no flash on load — inline script), plus **brand
  presets** via `data-brand` (`teal` default, `indigo`, `orange`, `rose`, `slate`) and a runtime custom accent
  (an institute's brand colour → `--accent` computed for light and dark with a contrast-safe ink). Provide
  `ThemeProvider`, `useTheme()`, `ThemeSwitch`, `BrandStyle` (server-safe `<style>` for an org accent).
- Density is comfortable on desktop; touch targets ≥ 40px under 900px.
- Respect `prefers-reduced-motion`.
- All tokens documented in `docs/design-system.md` with do/don't.

## Components (`src/components/ui/*`, one file each, exported from `src/components/ui/index.ts`)
Built on Radix primitives (`radix-ui` package), `cva`, `tailwind-merge` (`cn()` helper), `lucide-react` icons.
Each is accessible (labels, roles, keyboard, focus trap where relevant), themable, responsive, and has a
`data-slot` attribute. Variants via `cva`.

Actions: `Button` (primary, secondary, ghost, outline, danger, link; sizes; loading state; icon slots; `asChild`),
`IconButton` (required `label`), `ButtonGroup`, `CopyButton`.
Forms: `Form` (react-hook-form provider + `FormField` wiring zod errors and server `fieldErrors`), `Field`
(label, hint, `InfoTip`, error, required marker), `Input`, `Textarea` (auto-grow), `Select`, `Combobox`
(searchable, multi), `Checkbox`, `RadioGroup`, `Switch`, `Slider`, `DatePicker`, `TimePicker`,
`DateTimePicker`, `NumberInput`, `FileDropzone` (drag/drop, progress, errors, accept/size limits), `SearchInput`,
`SegmentedControl`, `TagInput`.
Display: `Card` (+ header/body/footer), `Badge`, `Chip` (removable), `StatusBadge` (maps a status string to tone),
`DifficultyBadge` (easy/medium/hard/mixed), `Avatar` + `AvatarGroup`, `Stat` (KPI tile with label, value, delta,
`InfoTip`, href), `ProgressBar`, `ProgressRing`, `Meter`, `Kbd`, `Separator`, `DescriptionList`, `Timeline`,
`Markdown` (safe renderer for AI output: headings, lists, code, tables; sanitised), `CodeBlock`, `EmptyState`,
`ErrorState`, `FeatureOffState` ("This feature isn't turned on" + action), `Skeleton` (+ presets: list, table, card,
page), `Spinner`, `Alert`/`Banner`, `Callout`.
Overlays: `Dialog`, `ConfirmDialog` (danger variant, async confirm with loading), `Sheet` (side / bottom; becomes
full-screen on phones), `Popover`, `Tooltip`, `InfoTip` (the (i) icon: hover, focus and tap; short text + optional
"Learn more"), `DropdownMenu`, `ContextMenu`, `CommandPalette` (⌘K, items passed in), `Toaster` + `toast()` (sonner
or own; success/error/info/loading/promise).
Navigation: `Tabs` (underline + pill, URL-syncable), `Breadcrumbs`, `Pagination`, `Stepper` (onboarding),
`Link`, `NavList`.
Data: `Table` primitives + `DataTable` (columns def, sorting, selection, row actions, empty/loading/error, sticky
header, **becomes stacked cards under 640px** with a `mobileCard` render), `List`/`ListItem`, `FilterBar`
(search + filter chips + sort), `CalendarMonth`/`CalendarWeek`/`CalendarAgenda` view primitives (render events
passed in; no data logic), `Chart` primitives (bar, line, donut, sparkline — light SVG, tokens for colours,
accessible table fallback) for dashboards.
Layout: `Page`, `PageHeader` (title, description, actions, back link, `InfoTip`; stacks on phone), `Section`,
`Stack`, `Cluster`, `Grid`, `SplitView` (list/detail that becomes one-at-a-time on phones), `Container`.

## App shells (`src/components/shell/*`)
- `AppShell` with props `{ variant: 'teacher' | 'student' | 'admin' | 'institute', nav: NavGroup[], user, workspace?,
  workspaces?, topbarSlot?, children }`: sticky left sidebar (collapsible), top bar (search/command, workspace
  switcher, notifications slot, theme switch, user menu), **phone**: compact top bar, bottom tab bar (first 4 nav
  items + More sheet with the rest + account items), content padded for the tab bar (`--mob-bottom`), a floating
  slot bottom-right for the assistant launcher that sits above the tab bar.
- `WorkspaceSwitcher` (personal + institutes, with role labels; `onSwitch` prop), `UserMenu`, `NotificationBell`
  (count + popover slot), `AssistantLauncher` (button + panel/sheet container; content passed as children).
- `AuthLayout` (centered card, brand), `OnboardingLayout` (stepper + progress).

## Gallery and docs
- `src/app/dev/ui/page.tsx` — a gallery showing every component and state, all themes and brands switchable,
  phone preview frame. Only available when `NODE_ENV !== 'production'` (return `notFound()` otherwise).
- `docs/design-system.md` — principles, tokens, themes, every component with props and usage examples, layout rules,
  phone rules, copy rules (from conventions), accessibility checklist.

## Tests
Vitest + Testing Library (`@testing-library/react`, `jsdom`) for interactive components (Dialog focus/close,
ConfirmDialog async, DataTable sort/select + mobile cards, Form field errors, InfoTip open on tap/focus, Tabs keyboard,
Combobox select). Add `vitest.config` projects so platform tests (node) and component tests (jsdom) both run under
`npm run test` — coordinate by putting your config in `vitest.ui.config.ts` and documenting it; the integrator will merge.

## Done when
Typecheck, lint and component tests pass; gallery renders with no console errors in light/dark and every brand, at
1440px and 390px; `docs/design-system.md` written.
