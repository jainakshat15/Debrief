# Debrief design system

Everything a page needs: tokens, themes, components and app shells. Build UI **only** from `@/components/ui`
and `@/components/shell`, with the semantic tokens below. Live gallery: **`/dev/ui`** (dev only; 404 in production).

- Components: `src/components/ui/*` (one per file, all exported from `@/components/ui`)
- Shells: `src/components/shell/*` (exported from `@/components/shell`)
- Tokens: `src/app/globals.css` · theme runtime: `src/components/ui/theme/*`
- Component tests: `npm run test:ui` (`vitest.ui.config.mts`, jsdom) — see [Tests](#tests)

## Principles

1. **Calm classroom.** Quiet teal-tinted neutrals, one accent, generous whitespace. Colour is for meaning
   (status, the brand accent, data), never decoration.
2. **Semantic, not literal.** Write `bg-surface text-ink-2 border-line`, never `bg-white text-gray-600` or hex.
   The Tailwind colour palette is removed (`--color-*: initial`) so raw colours do not compile.
3. **Every theme, every width.** Each component works in light, dark, every brand preset, a custom institute
   colour, and at 360px. Check `/dev/ui` (theme + brand switcher, phone preview) before you ship.
4. **Accessible by default.** Real buttons and links, visible focus, labels on every control, dialogs that trap
   focus, colour never the only signal, ≥ 40px touch targets on handhelds.
5. **Plain words.** Copy says what happens ("Schedule class", "Share with DSA Batch 7"), see [Copy](#copy-rules).

## Tokens

All tokens are CSS variables. Tailwind utilities map onto them (`bg-surface` → `var(--surface)`), so themes and
brands switch at runtime with no rebuild.

### Colour

| Token (utility suffix) | Use for | Don't |
|---|---|---|
| `bg` | App background behind cards | Card backgrounds |
| `surface` | Cards, sidebar, top bar, inputs | Page background |
| `surface-2` | Subtle panels, hover fills, chips, table headers | Text |
| `overlay` | Floating surfaces: popovers, menus, dialogs, toasts | Inline content |
| `scrim` | Backdrop behind modal dialogs/sheets | Anything else |
| `ink` | Primary text, headings | — |
| `ink-2` | Secondary text, descriptions, nav items | Disabled text |
| `ink-3` | Meta, captions, placeholders, icons (≥ 4.5:1 on surface) | Body copy |
| `ink-inverse` | Text on `bg-ink` (tooltips, InfoTip) | Text on accent (use `accent-contrast`) |
| `line` | Card borders, dividers | Input borders |
| `line-strong` | Input and secondary-button borders | Decorative dividers |
| `accent` | Primary buttons, selected states, focus, active nav bar | Large background areas |
| `accent-hover` | Hover of accent fills | — |
| `accent-soft` | Selected rows/nav, accent chips, tinted panels | Text |
| `accent-ink` | Accent-coloured **text** on surface/soft (links, active nav label) | Fills |
| `accent-contrast` | Text/icons **on** an `accent` fill | Text on surface |
| `success`, `warning`, `danger`, `info` (+ `-soft`) | Status text/icons; `-soft` for tinted backgrounds | Brand accents |
| `danger-contrast` | Text on a `danger` fill (danger buttons, badges) | — |
| `data-1` … `data-6` | Chart series (categorical, in this order). `data-1` follows the brand | UI chrome |
| `focus` | Focus outline (= accent) | — |

Do: pair a `-soft` background with its strong colour for text (`bg-warning-soft text-warning`).
Don't: put `text-accent` on `bg-accent-soft` for small text — use `text-accent-ink` (guaranteed ≥ 4.5:1).

### Type

Fonts (via `next/font`, self-hosted): **Bricolage Grotesque** (`font-display`, headings), **Figtree** (`font-sans`,
body), **JetBrains Mono** (`font-mono`, times/ids/code; add `tabular` for numbers).

| Utility | Size / line-height / weight | Use |
|---|---|---|
| `text-display` | 36px / 1.1 / 700 | Rare hero numbers, onboarding |
| `text-h1` | 28px / 1.2 / 700 | Page titles (`PageHeader`) |
| `text-h2` | 20px / 1.25 / 650 | Section titles |
| `text-h3` | 17px / 1.3 / 650 | Card titles |
| `text-h4` | 15px / 1.35 / 650 | Sub-headings, list titles |
| `text-body` | 15px / 1.5 | Default body |
| `text-small` | 13px / 1.45 | Secondary text, table cells, controls |
| `text-caption` | 12px / 1.4 | Meta, hints, badges |
| `eyebrow` | 12px caps, tracked, `ink-3` | Section labels ("NEXT 7 DAYS") |

Headings use `font-display` automatically (`h1`–`h4`). Inputs are 16px on phones (prevents iOS zoom).

### Space, radius, elevation, layers, motion

- **Spacing:** Tailwind's 4px scale (`gap-3` = 12px). Common rhythm: 6 (tight), 12 (stack), 16–20 (cards),
  22–28 (page sections). Page gutter: `px-(--gutter)` (16–40px fluid; 16px + safe area on handhelds).
- **Radii:** `rounded-xs` 4 · `rounded-sm` 7 (controls) · `rounded-md` 10 (cards) · `rounded-lg` 14 · `rounded-xl` 18
  (sheets, assistant) · `rounded-full` (pills, avatars).
- **Elevation:** `shadow-xs` (selected segment) · `shadow-sm` (raised cards) · `shadow-md` (popovers, menus) ·
  `shadow-lg` (dialogs, assistant). Dark theme uses deeper shadows automatically.
- **Layout vars:** `--page-max` 1180px, `--sidebar-w` 240px (`--sidebar-w-collapsed` 64px), `--topbar-h` 58px,
  `--tabbar-h` 60px, `--control-h` 36px (40px ≤ 900px), `--control-h-sm` 30/36px, `--control-h-lg` 44/48px.
- **`--mob-bottom`:** height of the phone tab bar (0 when there is none). Anything fixed to the bottom of the
  screen sits at `bottom: calc(16px + var(--mob-bottom))` (toasts and the assistant launcher already do).
- **Z-index layers** (`z-(--z-…)`): `sticky` 20 · `tabbar` 30 · `fab` 35 · `overlay` 40 · `modal` 50 · `popover` 60 ·
  `toast` 70 · `tooltip` 80.
- **Motion:** `--motion-fast` 120ms (hover, colour), `--motion-base` 180ms (popovers), `--motion-slow` 260ms (sheets);
  easings `ease-standard`, `ease-out`, `ease-in`. Animations: `animate-fade-in/out`, `animate-pop-in/out`,
  `animate-slide-in-{right,left,bottom}`, `animate-spin`, `animate-pulse`, `animate-shimmer`.
  `prefers-reduced-motion: reduce` collapses every duration to ~0 globally — don't add motion that carries meaning.
- **Focus:** `:focus-visible` draws a 2px `--focus` outline, offset 2px. Use the `focus-visible:focus-ring` (or
  `focus-ring-inset` inside scroll containers) utility on custom controls. Never remove an outline without a replacement.

### Breakpoints

| Name | Query | Tailwind | Meaning |
|---|---|---|---|
| phone | ≤ 640px | `max-sm:` | One column, stacked cards, full-screen dialogs |
| handheld | ≤ 900px | `max-md:` | Phone chrome (bottom tab bar), 40px touch targets |
| desktop | ≥ 901px | `md:` | Sidebar + top bar |
| wide | ≥ 1101px / 1280px | `lg:` / `xl:` | Extra columns |

Hooks for JS-driven layout: `useIsPhone()`, `useIsHandheld()`, `useMediaQuery(q)` (`false` on the server; prefer CSS).

## Themes and brands

`<html>` carries `data-theme="light|dark"` (always the *resolved* value) and optionally `data-brand`.

- **Preference**: `light`, `dark` or `system`, stored in the `debrief-theme` cookie. The inline `themeScript` in the
  root layout applies it before first paint (no flash). Without JS the `prefers-color-scheme` media query applies.
- **Brand presets** (`data-brand`): `teal` (default, no attribute), `indigo`, `orange`, `rose`, `slate`. They swap
  only the accent family (`accent`, `-hover`, `-soft`, `-ink`, `-contrast`, `data-1`) for light and dark.
  Values live in `globals.css` and are mirrored in `theme/brand-presets.ts`; `theme.test.ts` fails if they drift
  and checks every preset for ≥ 4.5:1 contrast.
- **Institute colour**: `<BrandStyle color="#7c3aed" />` derives a contrast-safe accent family for light and dark
  (`deriveAccent`): accent ≥ 4.5:1 on the surface, text on accent ≥ 4.5:1, `accent-ink` ≥ 4.5:1 on `accent-soft`.
  Invalid colours are ignored (it never emits user input into CSS). It outranks presets and the user's brand.
- `data-theme` / `data-brand` also work on any subtree (e.g. a preview card).

### API (`@/components/ui` or `@/components/ui/theme`)

| Export | What |
|---|---|
| `ThemeProvider` | Client component (already in the root layout). Keeps `<html>` in sync with system changes. Provides no context |
| `useTheme()` | `{ theme, resolvedTheme, brand, setTheme(pref), setBrand(preset) }`: each caller reads the cookie-backed store with `useSyncExternalStore` (server default while hydrating, then the saved value), so a saved theme never causes a hydration mismatch, even in Suspense sections that hydrate late |
| `ThemeSwitch` | `variant="segmented"` (Light/Dark/System radio group, `showLabels`) or `"toggle"` (one icon button) |
| `BrandStyle` | Server-safe `<style>`: `{ brand?: BrandPreset; color?: string; scope?: string; nonce?: string }` |
| `themeScript` | The no-flash inline script string (root layout `<head>`) |
| `deriveAccent(hex, theme)`, `contrast(a, b)`, `parseHex`, `isHexColor` | Pure colour helpers |
| `BRAND_PRESETS`, `BRAND_PRESET_TOKENS`, `THEME_COOKIE`, `BRAND_COOKIE` | Constants |

```tsx
// An institute layout (Server Component): apply the org colour everywhere, portals included.
<BrandStyle brand={org.brandPreset} color={org.brandColor} />
```

The root layout (`src/app/layout.tsx`) loads fonts, injects `themeScript`, and mounts `ThemeProvider`,
`TooltipProvider` and `Toaster`. Don't mount them again.

## Layout rules

- Pages: `<Page>` (max `--page-max`, centered, 22px gap) → `<PageHeader>` → sections/cards. Routes stay thin.
- Use `Stack` (vertical rhythm), `Cluster` (wrapping rows), `Grid` (responsive columns), `Section`, `Card`.
- Two-column dashboards collapse to one column ≤ 900px; KPI tiles go two-up on phones.
- Lists people scan row by row become stacked cards ≤ 640px (`DataTable` does this); comparison grids stay
  tables in a horizontal scroll container with a sticky first column (`TableContainer stickyFirstColumn`).
- List/detail screens use `SplitView` (one pane at a time on handhelds, with a back button).
- Every list has an `EmptyState` that says what to do next; every data region has loading (`Skeleton` presets)
  and error (`ErrorState` with retry) states. Feature-gated areas that are off render `FeatureOffState`.

## Phone rules (≤ 640px, handheld ≤ 900px)

- Handheld chrome: compact top bar (brand, role, search, bell, menu), bottom tab bar with the first four pages and
  **More** (rest of the pages + account). Content is padded by `--mob-bottom`; fixed things sit above it.
- Touch targets ≥ 40px (controls use `--control-h`, which grows under 900px). No hover-only actions — row actions
  live in a visible "More actions" button. Tooltips are hints only; use `InfoTip` (opens on tap) for explanations.
- Dialogs become full-screen sheets with sticky header and footer; side sheets become full-screen; menus stay menus.
- Page-header actions wrap under the title; filter bars wrap two-up; tabs scroll sideways with edge fades.
- Inputs are 16px to stop iOS zoom. Respect safe-area insets (`env(safe-area-inset-*)`, `pb-safe`).

## Copy rules

From `docs/conventions.md`:

- Plain words a teacher would use: **Batch** (never group/cohort/tag), **Class**, "Work to grade",
  "Classes to review", "Waiting for your reply", "Students falling behind".
- Buttons say exactly what happens: "Schedule class", "Share with DSA Batch 7" (not "Submit", "OK").
- Toasts confirm what happened: "Quiz saved". Errors say what went wrong and what to do.
- Empty states say what to do next ("No classes yet. Schedule your first class.").
- Anything not self-explanatory gets an `InfoTip` explaining what is counted and what to do.
- Never `alert/confirm/prompt` — use `ConfirmDialog`. Danger actions name the thing: "Delete DSA Batch 7".
- Sentence case everywhere. Numbers with units ("45 min", "2 d ago").


# Components (`@/components/ui`)

All components set `data-slot`, take `className`, and (where it makes sense) `asChild`. Variants use `cva`.

## Actions

### Button
The action button. Text says exactly what happens ("Schedule class", "Share with DSA Batch 7").
- `variant`: `primary` (one per view) · `secondary` (default) · `outline` · `ghost` · `danger` · `danger-ghost` · `link`
- `size`: `sm` · `md` · `lg` (heights come from `--control-h*`, so ≥ 40px under 900px)
- `loading` (spinner, disabled, `aria-busy`), `loadingText`, `iconLeft`, `iconRight`, `fullWidth`, `asChild`
```tsx
<Button variant="primary" iconLeft={<CalendarPlus />} loading={pending}>Schedule class</Button>
<Button asChild variant="secondary"><Link href="/teach/calendar">Open calendar</Link></Button>
```
Do: one primary per screen/region; put it last in a row. Don't: "Submit", "OK", or icon-only text buttons (use IconButton).

### IconButton
Square icon-only button. `label` is required: it is the accessible name and the tooltip.
- `label`, `icon`, `variant` (`ghost` default · `secondary` · `primary` · `danger`), `size`, `loading`, `tooltip` (default true), `asChild` (icon is placed inside the child)
```tsx
<IconButton label="Edit class" icon={<Pencil />} onClick={edit} />
```

### ButtonGroup
Related buttons shown together. `role="group"`, requires `aria-label`.
- `variant`: `attached` (joined borders) · `spaced`; `orientation`
```tsx
<ButtonGroup aria-label="Pages"><Button>Previous</Button><Button>Next</Button></ButtonGroup>
```

### CopyButton
Copies text (invite links, join codes) and confirms inline ("Copied", announced via `aria-live`). Falls back to `execCommand` and shows "Couldn't copy" on failure.
- `value`, `label` (default "Copy"), `copiedLabel`, `iconOnly`, `onCopied`, Button `variant`/`size`
```tsx
<CopyButton value={inviteUrl} label="Copy invite link" />
```

### WhatsAppButton
Link that opens WhatsApp (`wa.me`) with a bold title, a note and a link to a student page typed in; the teacher picks the chat and sends it. Debrief sends nothing. Disabled until the page is live. Show it only when students can already open the page and the student portal is on.
- `title`, `note` (shortened after 600 characters), `path` (`/learn/…`), Button `variant`/`size`
```tsx
<WhatsAppButton title={quiz.title} note="Closes Friday." path={`/learn/quizzes/${quiz.id}`} />
```

## Forms

### Field
Label + control + hint + error. Generates ids and passes `id`, `aria-describedby`, `aria-invalid`, `required`, `disabled` to the control inside through `useField()` (Input, Textarea, Select, Combobox, NumberInput, DatePicker, TagInput, FileDropzone, Checkbox, Switch, Slider all read it).
- `label`, `hint`, `info` (InfoTip next to the label), `infoLabel`, `error`, `required` (red `*` + sr "required"), `optional` ("(optional)"), `disabled`, `hideLabel`, `id`
- Also exported: `FieldLabel`, `FieldHint`, `FieldError`, `Fieldset` (`legend`, `hint`, `error`, `hideLegend` — for radio/checkbox groups), `useField`, `useFieldControlProps` (for custom controls)
```tsx
<Field label="Meeting link" required hint="Zoom, Meet or Teams" error={errors.link}>
  <Input type="url" />
</Field>
```
Do: mark the rarer case — `required` when most fields are optional, `optional` when most are required. Don't: put the explanation in the placeholder (it disappears); use `hint` or `info`.

### Form, FormField, useZodForm, applyServerErrors
react-hook-form + zod. The same zod schema validates on the server.
- `useZodForm(schema, { defaultValues })` → RHF form (mode `onTouched`)
- `<Form form onSubmit onInvalid>` — `<form noValidate>` with FormProvider
- `<FormField control={form.control} name label hint info required>{(field, state) => <Input {...field} />}</FormField>` — a Field fed by the field's error
- `applyServerErrors(form, fieldErrors, formError?)` — maps server `fieldErrors` (`Record<string, string[] | string>`) onto fields, focuses the first; unknown keys and `formError` go to `root.server`
- `<FormError />` — form-level alert (reads `root.server`), `<FormActions sticky align>` — button row (sticky above the tab bar on phones), `<FormSubmit>` — primary submit with spinner while submitting
```tsx
const form = useZodForm(createClassSchema, { defaultValues: { title: "" } });
<Form form={form} onSubmit={async (v) => {
  const res = await createClass(v);
  if (!res.ok) return applyServerErrors(form, res.error.fieldErrors, res.error.message);
  toast.success("Class scheduled");
}}>
  <FormError />
  <FormField control={form.control} name="title" label="Class title" required>{(f) => <Input {...f} />}</FormField>
  <FormActions><FormSubmit>Schedule class</FormSubmit></FormActions>
</Form>
```
Custom controls map `value`/`onChange`: `{(f) => <Combobox options={o} value={f.value} onValueChange={f.onChange} />}`.

### Input
Single-line text. `size` (`sm`/`md`/`lg`), `leading` / `trailing` adornments (icon, "₹", small button). `controlVariants` is exported for custom controls with the same look.
```tsx
<Input leading={<span>₹</span>} inputMode="numeric" />
```

### Textarea
Grows with content (`field-sizing: content`, JS fallback). `autoGrow` (default true), `minRows` (3), `maxRows` (12), `showCount` (uses `maxLength`).

### Select
Radix Select for short lists. Convenience `options` (`{ value, label, description?, disabled?, group? }`), `placeholder`, `size`, plus `value`/`onValueChange`. Primitives: `SelectRoot`, `SelectTrigger`, `SelectValue`, `SelectContent`, `SelectItem`, `SelectGroup`, `SelectLabel`, `SelectSeparator`. Inside a Field the trigger's name is "label + chosen value".
Don't: use for more than ~10 options or anything users search — use Combobox.

### Combobox
Searchable select (cmdk) for long lists: students, batches, topics. Single or `multiple` (chips with remove buttons, list stays open).
- `options` (`{ value, label, description?, disabled?, group? }`), `value`/`defaultValue`/`onValueChange` (`string | null` or `string[]`), `placeholder`, `searchPlaceholder`, `emptyMessage`, `clearable` (single; click the selected item again), `maxVisibleChips`
```tsx
<Combobox multiple options={batches} value={ids} onValueChange={setIds} />
```

### Checkbox / CheckboxCard
Radix checkbox; `checked` can be `"indeterminate"`. Optional `label` and `description`. `CheckboxCard` is the bordered clickable row (highlights when checked) for choices like features.
```tsx
<Checkbox label="Email me when the summary is ready" checked={on} onCheckedChange={(v) => setOn(v === true)} />
```

### RadioGroup / RadioGroupItem
Pick one of a few visible options. `options` convenience or `RadioGroupItem` children; `variant` `default` | `card`; `orientation`. Wrap in `Fieldset legend` (or pass `aria-label`).

### Switch
On/off setting that applies immediately. `label`, `description`, `labelPosition` (`end` default, `start` for settings rows), `size` (`sm`/`md`).
Do: use for instant settings. Don't: use inside a form that has a Save button — use Checkbox.

### Slider
Radix slider (single or range). `formatValue` (also `aria-valuetext`), `showValue`, `min`/`max`/`step`. Needs a Field label or `aria-label`.

### NumberInput
Number with − / + steppers, arrow keys step, clamps to `min`/`max` on blur. `value`/`onValueChange(number | null)`, `step`, `precision`, `unit` ("min"), `hideSteppers`. Renders `role="spinbutton"` with a numeric keyboard on phones.

### SearchInput
Search box with icon, clear button (Escape also clears) and optional `debounceMs`.
- `value`, `defaultValue`, `onValueChange(value)`, `placeholder`, `label` (aria-label, default "Search"), `debounceMs`, `size`

### SegmentedControl
Switch between 2–5 views or modes (List / Calendar). Always keeps one value. `options` (`{ value, label, icon?, disabled?, aria-label? }`), `value`/`onValueChange`, `aria-label` (required), `size`, `fullWidth`. Scrolls sideways when it doesn't fit.
Don't: use to navigate between pages — use Tabs.

### TagInput
Type and press Enter or comma to add (paste of comma/newline lists works); Backspace removes the last tag. `value`/`onValueChange(string[])`, `maxTags`, `validate(tag) → message | null`, `caseInsensitive` dedupe (default true). Errors are shown inline (`role="alert"`).

### DatePicker
A day (local `Date`, time ignored). Popover with an accessible calendar grid on desktop (arrows, Home/End, PageUp/PageDown, Shift+Page = year), the phone's native picker on phones (`nativeOnPhone`).
- `value`/`onValueChange(Date | null)`, `min`, `max`, `isDateDisabled`, `clearable`, `weekStartsOn` (1 = Monday), `locale`, `format` (Intl options), `name` (adds a hidden `YYYY-MM-DD` input)
- `CalendarGrid` and the helpers `toISODate`, `fromISODate`, `addDays`, `addMonths`, `isSameDay`, `startOfDay` are exported from `calendar-grid.tsx`.

### TimePicker
Time of day via the native `<input type="time">` (keyboard and phone friendly, 12/24h per locale). `value` `"HH:mm"`, `onValueChange`, `stepMinutes` (5), `min`, `max`.

### DateTimePicker
DatePicker + TimePicker combined into one local `Date`. `value`/`onValueChange`, `min`, `max`, `stepMinutes`, `defaultTime` ("09:00"), `timeZoneNote` ("Times are in Asia/Kolkata"), `dateLabel`/`timeLabel`. Stacks under 360px.
Do: show the time zone note whenever the viewer and the class may be in different zones.

### FileDropzone
Drag and drop or browse (keyboard: Tab to the button, Enter). Validates `accept`, `maxSize` (bytes) and `maxFiles` with friendly messages; lists files with size, per-file progress bar and status; remove buttons. No upload logic: you own the `files` array.
- `files: DropzoneFile[]` (`{ id, file?, name, size, progress?, status?: 'queued'|'uploading'|'done'|'error', error? }`), `onFilesChange`, `accept`, `maxSize`, `maxFiles`, `multiple`, `title`, `description`, `onReject(errors)`
- `formatBytes(n)` is exported.
```tsx
<FileDropzone files={files} onFilesChange={setFiles} accept=".pdf,video/*" maxSize={2 * 1024 ** 3} />
```

## Display

Shared type: `Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info"` (exported from `badge.tsx`).
Every coloured element also carries a word, icon, bar count or pattern — colour is never the only signal.

### Card
Bordered surface that groups content. `card.tsx` exports `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardBody`, `CardFooter`, `cardVariants`.
- `Card`: `variant` `default | flat | soft | elevated | interactive`, `padding` `none | sm | md | lg` (md = 20px, 16px on phones), `asChild`.
- `CardHeader`: `title`, `description`, `actions`, `info` (InfoTip text), `titleAs` (`h2 | h3 | h4`, default h3).
- `CardFooter`: right-aligned action row with a top rule.
```tsx
<Card>
  <CardHeader title="Today & upcoming" description="Next seven days." info="Classes you teach in this workspace."
    actions={<Button size="sm" variant="ghost">Full calendar</Button>} />
  <CardBody>…</CardBody>
</Card>
<Card variant="interactive" asChild><Link href="/teach/classes/1">…</Link></Card>
```
Do: use `soft` for asides/grouped settings. Don't: nest cards more than one level.

### Badge
Short non-interactive label. Props: `tone`, `variant` `soft | solid | outline` (default soft), `size` `sm | md`, `dot` (`true | "pulse"`), `icon`.
```tsx
<Badge tone="info">2 new</Badge>
<Badge tone="danger" dot="pulse">Live</Badge>
```
Don't: make badges clickable — use `Chip`.

### Chip
Compact token: filter toggle, removable value, or tag. Props: `children`, `tone`, `selected`, `onClick` (renders a `<button aria-pressed>`), `onRemove` (adds a remove button labelled "Remove {text}"; pass `removeLabel` when children isn't plain text), `icon`, `disabled`.
```tsx
<Chip selected={on} onClick={toggle} icon={<Users />}>DSA Batch 7</Chip>
<Chip tone="accent" onRemove={() => remove(t)}>Graphs</Chip>
```

### StatusBadge
Maps any status string (case and `_`/`-`/space insensitive) to tone + label + icon/dot via `DEFAULT_STATUS_MAP`: scheduled, upcoming, live, recording (pulsing dot), joining, processing, generating, ready, completed, done, shared, draft, published, archived, failed, error, cancelled, pending, submitted, graded, late, overdue, missing, absent, present, active, invited, disabled/off ("Off"), enabled/on ("On"), paused, expired. Unknown statuses render neutral with a humanised label (`needs_review` → "Needs review").
Props: `status`, `map` (partial overrides keyed by status), `label` (override text), `size`. Helpers: `resolveStatus`, `normaliseStatus`, `humaniseStatus`.
```tsx
<StatusBadge status={cls.status} />
<StatusBadge status="ready" map={{ ready: { label: "Ready to share", tone: "accent" } }} />
```

### DifficultyBadge, DifficultyPicker, DifficultyMix
`difficulty-badge.tsx`. Levels: `easy | medium | hard` (+ `mixed`).
- `DifficultyBadge { level, compact? }` — word + 1–3 signal bars (mixed: three dots); screen readers hear "Difficulty: Hard" even when compact.
- `DifficultyPicker { value, onValueChange, allowMixed?, size?, label?, disabled? }` — radiogroup, arrow keys move and select; segments fill the row on phones.
- `DifficultyMix { easy, medium, hard, hideText? }` — proportional bar ("4 easy · 3 medium · 2 hard"); hard is hatched.

### Avatar + AvatarGroup
- `Avatar { name, src?, size: xs | sm | md | lg | xl, decorative? }` — photo with initials fallback; tone is a stable hash of the name. Use `decorative` when the name is printed next to it.
- `AvatarGroup { people?: {name, src?}[] | children, max = 4, size = "sm" }` — overlapping, "+N" overflow, group labelled with the names.

### Stat + StatGrid
KPI tile. `Stat { label, value, unit?, delta?: { value, direction: up|down|flat, positiveIs?: up|down, label? }, hint?, info?, href?, icon?, tone? }`.
`tone` adds the coloured left edge used on dashboards. `href` makes the whole tile a link (InfoTip stays clickable). Delta colour follows `positiveIs`; the direction is also announced ("Up"/"Down").
`StatGrid` — auto-fit (min 190px) on desktop, two-up on phones with an odd last tile spanning.
```tsx
<StatGrid>
  <Stat label="Work to grade" value={3} hint="2 items · oldest 1 d ago" info="Submissions waiting for marks." tone="warning" icon={<Award />} href="/teach/grading" />
</StatGrid>
```

### ProgressBar
`{ label, value: number | null (null = indeterminate), max = 100, tone, size sm|md|lg, showValue?, valueText?, hideLabel? }`. `role="progressbar"` with label and value text.

### ProgressRing
SVG ring. `{ label, value, max, size (px, 56), thickness (6), tone, children? (centre, default %; null for none) }`.

### Meter
A value within a known range (`role="meter"`), coloured by band. `{ label, value, min, max, low?, high?, optimum: "high" | "low", valueText?, hideLabel?, size }`. Value text is always visible; band is announced. `meterBand()` is exported.

### Kbd
`<Kbd>Ctrl</Kbd> <Kbd>K</Kbd>` — keyboard key.

### Separator
Radix separator, decorative by default. `{ orientation, label? }` — `label` renders "—— or ——".

### DescriptionList
`{ items: { term, description, info?, id? }[], columns: 1 | 2 }`. 1 = term beside value; 2 = two columns of stacked pairs. Always stacks on phones.

### Timeline
`{ items: { id, title, time?, dateTime?, description?, icon?, tone?, status? }[] }` — ordered list with a connecting rule; `status` is trailing content (e.g. a StatusBadge).

### Markdown
Safe renderer for AI output and notes: `<Markdown headingOffset={1}>{text}</Markdown>`.
- GFM: tables (in a scrollable, focusable region), task lists, strikethrough.
- **Raw HTML is never rendered** (`skipHtml`). Links pass `safeUrl()`: only http(s), mailto, relative paths and `#anchors`; `javascript:`/`data:`/`//host` links become plain text. External links open in a new tab with `rel="noopener noreferrer nofollow"`. Images render as a link ("Image: alt") — no remote image loads.
- Headings are pushed down `headingOffset` levels (default 1: `#` → `<h2>`) because the page owns the `<h1>`.
- Fenced code renders as `CodeBlock`.
Don't: pass HTML strings expecting them to render. Don't: use `dangerouslySetInnerHTML` for AI output anywhere.

### CodeBlock
`{ code, language?, copyable = true, wrap = false }` — header with language, Wrap toggle (`aria-pressed`) and Copy (announces "Code copied"). Scrolls sideways; the `<pre>` is focusable for keyboard scrolling.

### EmptyState
`{ icon?, title, description?, action?, secondaryAction?, size: compact | default, titleAs? }`. Every list needs one: say what it is and what to do next.
```tsx
<EmptyState icon={<CalendarPlus />} title="No classes yet" description="Schedule your first class and Debrief will record it."
  action={<Button variant="primary">Schedule class</Button>} />
```

### ErrorState
`{ title = "Something went wrong", description, onRetry?, retryLabel = "Try again", retrying?, action?, code? (request id), icon?, size, titleAs = h2 }`. `role="alert"`. Client component (used by `error.tsx`).

### FeatureOffState
For `FEATURE_DISABLED`: `{ feature?, description?, action?, titleAs? }` → "Quizzes isn't turned on" / "This feature isn't turned on". With an `action` (teachers: link to feature settings) the copy says how to turn it on; without one (students) it says to ask their teacher.

### Skeleton
`Skeleton { className }` (decorative block) plus presets that announce loading once (`role="status"`, sr "Loading"): `SkeletonText { lines }`, `SkeletonList { rows }`, `SkeletonTable { rows, cols }`, `SkeletonCard`, `SkeletonPage` (for `loading.tsx`), and `SkeletonRegion { label }` to wrap custom skeleton layouts.

### Alert + Banner
`{ tone: info | success | warning | danger, title?, children?, action?, onDismiss?, dismissLabel?, icon? }`. Icon + hidden word ("Warning:") per tone; danger uses `role="alert"`, others `role="status"`. `Banner` is the full-width page/app strip with gutter padding.
Do: Alert for state of the page/section. Don't: use it for transient confirmations — use `toast()`.

### Callout
Soft tinted aside: `{ tone: tip | note | ai | warning | neutral, title?, children, icon? }`. Use `ai` to mark AI-written content ("Check it before sharing").

## Layout

### Page
The page column inside the shell: `<Page width="default | narrow | wide | full">` — centred, max `--page-max` (1180px), 22px vertical gap (16px on phones).

### PageHeader
`{ title, description?, eyebrow?, actions?, backHref?, backLabel = "Back", info?, meta? }`. Renders the page's only `<h1>`. Actions sit right on desktop and wrap under the title, full width, on phones.
```tsx
<PageHeader eyebrow="Saturday, November 14" title="Good morning, Priya" description="1 class later today"
  actions={<Button variant="primary" iconLeft={<Plus />}>Schedule a class</Button>} />
```

### Section
`{ title?, description?, actions?, info?, titleAs = h2 }` — a `<section>` labelled by its heading.

### Stack
Vertical rhythm: `{ gap: none | xs | sm | md | lg | xl, align, asChild }`.

### Cluster
Wrapping row: `{ gap, justify: start | center | end | between, align, wrap = true, asChild }`.

### Grid
`{ cols: 1 | 2 | 3 | 4 | "main" | "auto", gap: sm | md | lg, align, minItemWidth (auto only, default 260px) }`.
2 → 1 column under 900px; 3/4 → 2 under 1100px → 1 on phones; `main` = 1.55 : 1 (dashboard main + aside), one column under 900px.

### Container
For pages outside the shell (auth, onboarding, marketing): `{ size: sm | md | lg | full }`, gutter padding.

### SplitView
List/detail: `{ list, detail, hasSelection, onBack?, backLabel?, listLabel?, detailLabel?, listWidth = "340px", emptyDetail? }`. Desktop shows both panes (`emptyDetail` when nothing is selected); handheld (≤ 900px) shows the list, or the detail with a back button that calls `onBack`. Give it a height (it scrolls each pane).

## Overlays

All overlays portal to `<body>`, use `bg-overlay` surfaces over a `bg-scrim` backdrop, sit on the z-index layers
(`--z-modal` 50, `--z-popover` 60, `--z-toast` 70, `--z-tooltip` 80), close with Escape, and return focus to the
element that opened them. Animations use the motion tokens and switch off under `prefers-reduced-motion`.

### Dialog
Modal for a focused task (a form, a detail). Centered card on desktop; **full-screen on phones** (≤640px) with a
sticky header and footer and safe-area padding. Focus is trapped (Radix Dialog).

- `Dialog` (`open`, `onOpenChange`, `defaultOpen`), `DialogTrigger` (`asChild`), `DialogClose`
- `DialogContent` — `size: "sm" | "md" | "lg" | "xl"` (420/560/760/1000px, default `md`), `showClose` (default true), `closeLabel`
- `DialogHeader`, `DialogTitle` (required for a11y; `className="sr-only"` to hide), `DialogDescription`
- `DialogBody` (scrolls), `DialogFooter` (buttons; stretch to full width on phones)

```tsx
<Dialog>
  <DialogTrigger asChild><Button variant="primary">Schedule a class</Button></DialogTrigger>
  <DialogContent size="md">
    <DialogHeader>
      <DialogTitle>Schedule a class</DialogTitle>
      <DialogDescription>The bot joins at the start time and records the class.</DialogDescription>
    </DialogHeader>
    <DialogBody>{/* form fields */}</DialogBody>
    <DialogFooter>
      <DialogClose asChild><Button>Cancel</Button></DialogClose>
      <Button variant="primary" type="submit">Schedule class</Button>
    </DialogFooter>
  </DialogContent>
</Dialog>
```
Do: put the primary action last in the footer. Don't: stack dialogs on dialogs; use a Sheet or a page instead.

### ConfirmDialog
Asks before a destructive or important action (Radix AlertDialog, role `alertdialog`). **Never** use
`window.confirm`.

- `title`, `description?`, `confirmLabel` (say what happens: "Delete quiz"), `cancelLabel = "Cancel"`
- `tone: "default" | "danger"` (danger shows a warning icon and a red confirm button)
- `onConfirm: () => void | Promise<unknown>` — a returned promise keeps the dialog open with a loading confirm
  button (Cancel and Escape disabled); resolve closes it, reject shows `error.message` inline (or `errorFallback`)
  and keeps it open so the person can retry.
- `trigger?` (rendered `asChild`) or controlled `open` / `onOpenChange`
- `ConfirmProvider` + `useConfirm()` → `confirm(options): Promise<boolean>` for imperative flows.

```tsx
<ConfirmDialog
  trigger={<Button variant="danger-ghost" iconLeft={<Trash2 />}>Delete quiz</Button>}
  tone="danger"
  title="Delete “Shortest paths warm-up”?"
  description="Students lose access straight away. Marks already given stay in the gradebook."
  confirmLabel="Delete quiz"
  onConfirm={async () => { await deleteQuiz(id); toast.success("Quiz deleted"); }}
/>

const confirm = useConfirm();
if (await confirm({ title: "Archive DSA Batch 7?", confirmLabel: "Archive batch" })) archive();
```
Phones: the confirm card docks to the bottom of the screen with full-width buttons.

### Sheet
A side panel or bottom sheet (Radix Dialog: focus trap, scroll lock). Side sheets fill the screen on phones; the
bottom sheet has rounded top corners, a handle, `max-height: calc(100dvh - 48px)` and safe-area padding.

- `Sheet`, `SheetTrigger`, `SheetClose`
- `SheetContent` — `side: "right" | "left" | "bottom"` (default right), `size: "sm" | "md" | "lg"` (360/480/720px for side sheets), `showClose`
- `SheetHeader`, `SheetTitle` (required), `SheetDescription`, `SheetBody` (scrolls), `SheetFooter`

```tsx
<Sheet>
  <SheetTrigger asChild><Button>Class details</Button></SheetTrigger>
  <SheetContent side="right" size="md">
    <SheetHeader><SheetTitle>Graphs II</SheetTitle></SheetHeader>
    <SheetBody>…</SheetBody>
    <SheetFooter><Button variant="primary">Open class</Button></SheetFooter>
  </SheetContent>
</Sheet>
```

### DropdownMenu
Action menus (Radix DropdownMenu: arrow keys, typeahead, submenus). Items are 40px+ tall under 900px; shortcuts
hide on handhelds.

`DropdownMenu`, `DropdownMenuTrigger` (`asChild`), `DropdownMenuContent` (`align` default `start`),
`DropdownMenuItem` (`icon`, `shortcut` (hidden on handhelds), `trailing` (always shown), `tone: "default" | "danger"`, `inset`, `disabled`, `onSelect`, `asChild` to render a `Link` as the item),
`DropdownMenuCheckboxItem`, `DropdownMenuRadioGroup` + `DropdownMenuRadioItem`, `DropdownMenuLabel`,
`DropdownMenuSeparator`, `DropdownMenuGroup`, `DropdownMenuSub` + `DropdownMenuSubTrigger` + `DropdownMenuSubContent`,
`DropdownMenuShortcut`.

```tsx
<DropdownMenu>
  <DropdownMenuTrigger asChild><IconButton label="More actions" icon={<MoreHorizontal />} /></DropdownMenuTrigger>
  <DropdownMenuContent align="end">
    <DropdownMenuItem icon={<Pencil />} onSelect={edit}>Edit</DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => setConfirmOpen(true)}>Delete quiz</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
```
Do: open a ConfirmDialog from a danger item (controlled `open`). Don't: put navigation-only lists in a menu; use links.

### ContextMenu
Right-click / long-press menu with the same parts as DropdownMenu (`ContextMenu`, `ContextMenuTrigger`,
`ContextMenuContent`, `ContextMenuItem`, `ContextMenuCheckboxItem`, `ContextMenuRadioGroup`, `ContextMenuRadioItem`,
`ContextMenuLabel`, `ContextMenuSeparator`, `ContextMenuShortcut`, `ContextMenuSub*`).
Don't: make it the only way to reach an action — touch and keyboard users may never find it.

### CommandPalette
⌘K / Ctrl+K search over pages and actions (cmdk inside a Radix Dialog; full-screen on phones). It filters, navigates
and calls back; it never loads data itself.

- `open`, `onOpenChange`, `groups: { id, label?, items: CommandItem[] }[]`
- `CommandItem`: `{ id, label, description?, icon?, keywords?, shortcut?, href?, onSelect?, disabled? }` — `href`
  navigates with `router.push`, then `onSelect` runs.
- `placeholder`, `emptyMessage`, `title` (dialog label), `hotkey` (default true — mount only one palette with it)
- `CommandPaletteTrigger` — a search-field-looking button with the ⌘K / Ctrl K hint; collapses to an icon on phones.
- `useCommandPaletteHotkey(onToggle, enabled?)`, `useModifierKeyLabel()` ("⌘" on Apple, "Ctrl" elsewhere).

```tsx
const [open, setOpen] = useState(false);
<CommandPaletteTrigger onClick={() => setOpen(true)} />
<CommandPalette open={open} onOpenChange={setOpen} groups={[{ id: "pages", label: "Pages", items: navItems }]} />
```

### Toaster and toast()
`Toaster` is mounted once in the root layout (sonner, styled with tokens, follows the resolved theme). Desktop:
bottom-right. Phones: full width at the bottom, **above the tab bar** (`calc(12px + var(--mob-bottom))`) **and above
sticky footer action bars**: an element with `data-sticky-footer` (`FormActions sticky`, the onboarding footers) raises
`--toast-bottom` on phones (< 640px), which the Toaster adds to its offset. Mark any new sticky bottom action bar the
same way. Each type
has a coloured left edge and icon, so colour is never the only signal; errors stay 8 s.

Import from `@/components/ui/toast`, never from `sonner`:

```ts
toast.success("Quiz saved");
toast.error("Couldn't save the quiz", { description: "Check your connection and try again." });
toast.info("The bot joins 2 minutes early");
toast.warning("2 students haven't accepted the invite");
toast("Summary shared with DSA Batch 7", { action: { label: "Undo", onClick: undo } });
const id = toast.loading("Uploading recording…"); toast.success("Recording uploaded", { id });
await toast.promise(save(), { loading: "Saving…", success: "Quiz saved", error: (e) => messageOf(e) }); // returns save()'s result
toast.dismiss(id);
```
Copy: confirm what happened ("Quiz saved"), or say what failed and what to do next.

### Popover, Tooltip, InfoTip
See Foundations. Tooltip labels controls (hover/focus only — not reachable on touch); InfoTip (the (i) icon)
explains things and works on hover, keyboard focus and tap; Popover holds small interactive content.

## Navigation

### Tabs
Radix Tabs with two looks: `variant="underline"` (page sections, default) and `variant="pill"` (compact view
switches). Arrow keys, Home/End move between tabs. On narrow screens the list scrolls sideways with faded edges and
no scrollbar; triggers are 44px tall under 900px.

- `Tabs` — `value` / `defaultValue` / `onValueChange`, `variant`, `syncWithUrl?: string` (search-param name; the
  active tab is kept in `?name=` with `router.replace(…, { scroll: false })`; the default tab removes the param.
  Uses `useSearchParams` behind an internal Suspense boundary that renders `defaultValue` until params are known)
- `TabsList` (give it `aria-label`), `TabsTrigger` (`value`, `icon?`, `count?`, `disabled`), `TabsContent`

```tsx
<Tabs defaultValue="summary" syncWithUrl="tab">
  <TabsList aria-label="Class">
    <TabsTrigger value="summary">Summary</TabsTrigger>
    <TabsTrigger value="questions" count={3}>Questions</TabsTrigger>
  </TabsList>
  <TabsContent value="summary">…</TabsContent>
  <TabsContent value="questions">…</TabsContent>
</Tabs>
```
Don't: hide a feature's tab by disabling it when the feature is off — leave it out entirely.

### Breadcrumbs
`<nav aria-label="Breadcrumb">`; the last item gets `aria-current="page"`. `items: { label, href? }[]`. On phones
with more than three items only the first, the parent and the current page show (the middle becomes "…").

```tsx
<Breadcrumbs items={[{ label: "Classes", href: "/teach/classes" }, { label: "Graphs II" }]} />
```

### Pagination
`page` (1-based), `pageCount`, `siblingCount = 1`, and either `getHref(page)` (links — preferred for server-rendered
lists) or `onPageChange(page)` (buttons). Renders nothing when `pageCount <= 1`. Phones show "Page 4 of 20" with
Previous/Next. `paginationRange()` is exported for custom layouts.

```tsx
<Pagination page={page} pageCount={pages} getHref={(p) => `?page=${p}`} />
```

### Stepper
Progress through a flow (onboarding). `steps: { id, label, description? }[]`, `current` (0-based),
`orientation: "horizontal" | "vertical"`, `onStepClick?(index)` (only completed steps are clickable), `label`.
The current step has `aria-current="step"`; completed steps show a check. Horizontal collapses to
"Step 2 of 4 · Pick features" with a segmented bar on phones.

### Link
`next/link` with design-system styling. `variant: "default" | "muted" | "inherit" | "plain"`. External URLs (or
`external`) open in a new tab with `rel="noopener noreferrer"`, an icon, and "(opens in new tab)" for screen
readers (`hideExternalIcon` to drop the icon only).

```tsx
<Link href="/teach/calendar">Open calendar</Link>
<Link href="https://zoom.us/j/123">Join link</Link>
```

### NavList
Sidebar / sheet navigation built from `NavGroup[]` (`@/components/ui/nav-types`: `{ id?, label?, items: NavItem[] }`,
`NavItem = { id?, label, href, icon?, badge?, badgeTone?, match?, external? }`). The current item gets
`aria-current="page"`; when several match, **the longest href wins** (so `/teach/classes/settings` beats
`/teach/classes`). `match: "exact"` for index routes.

- `groups`, `pathname?` (defaults to `usePathname()`), `collapsed?` (icons only, labels in tooltips; neutral counts
  hide, danger/accent badges become a dot; the count stays in the accessible name), `onNavigate?` (e.g. close the More
  sheet), `iconMap?: Record<string, LucideIcon>` (resolves string icons from manifests), `layout: "list" | "grid"`
  (grid = two-up for the phone More sheet), `label` (nav accessible name)
- `NavListItem`, `findActiveHref(groups, pathname)` exported for custom layouts.

```tsx
<NavList groups={nav} iconMap={NAV_ICONS} label="Teacher" />
```
Do: only include items for features that are on. Don't: use NavList for in-page tabs.

## Data

All data components render what you pass in. They never fetch. Sort, filter and paginate on the server for big lists, then pass the page in.

### Table primitives (`table.tsx`)

Styled `<table>` parts for hand-built tables, especially comparison grids (marks, attendance, usage) where people read across columns.

Exports: `TableContainer` (`stickyFirstColumn?`, `bordered?`), `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableRow` (`selected?`, `interactive?`), `TableHead` (`align?`, `sortDirection?: 'asc' | 'desc' | false`, `onSort?`), `TableCell` (`align?`, `numeric?`), `TableCaption`, type `SortDirection`.

```tsx
<TableContainer stickyFirstColumn>
  <Table className="min-w-[560px]">
    <TableCaption>Marks by quiz</TableCaption>
    <TableHeader><TableRow><TableHead>Student</TableHead><TableHead align="right">Quiz 1</TableHead></TableRow></TableHeader>
    <TableBody><TableRow><TableCell>Aarav</TableCell><TableCell numeric>8</TableCell></TableRow></TableBody>
  </Table>
</TableContainer>
```

- Do: give comparison grids a `min-w-*` and `stickyFirstColumn`, so phones scroll sideways and the first column stays put.
- Do: use `TableHead onSort` + `sortDirection`. It sets `aria-sort` and renders a real button.
- Don't: use primitives for row lists people scan one row at a time. Use `DataTable`, which becomes cards on phones.

### DataTable (`data-table.tsx`)

A typed table with sorting, selection, bulk actions, row menus, row click and empty, loading and error states. Under 640px it becomes stacked cards.

Key props (`DataTableProps<T>`):

| Prop | Notes |
|---|---|
| `data`, `columns: ColumnDef<T>[]`, `getRowId` | required |
| `ColumnDef` | `id`, `header`, `cell(row, i)`, `sortValue?(row)` (makes it sortable on the client), `sortable?` (with `manualSorting`), `align?`, `width?`, `hideOnMobile?`, `mobileLabel?`, `rowHeader?` (default: first column), `headerClassName?`, `cellClassName?` |
| `sort` / `defaultSort` / `onSortChange` | controlled or uncontrolled `{ columnId, direction }` or `null`. Clicking cycles through ascending, descending, then off |
| `manualSorting` | the parent sorts (e.g. on the server); the table only reports changes |
| `selectable`, `selectedIds` / `defaultSelectedIds`, `onSelectionChange`, `isRowSelectable` | checkboxes and select-all (shows indeterminate) |
| `bulkActions(selectedRows)` | toolbar shown while rows are selected, with "N selected" and "Clear selection" |
| `rowActions(row) => RowAction[]` | `{ label, icon?, onSelect, tone?: 'danger', disabled? }`, shown in a "More actions for …" menu |
| `onRowClick` | whole row clickable (mouse, Enter and Space). Clicks on controls inside the row are ignored |
| `getRowLabel` | the row's name for checkbox and menu labels ("Select Aarav Patel") |
| `loading`, `loadingRows` | skeleton rows or cards, `aria-busy` |
| `error: { title?, description?, onRetry? }` | renders `ErrorState` |
| `emptyState` | node shown when there are no rows. Say what to do next |
| `caption`, `captionHidden` | describes the table for screen readers |
| `stickyHeader` + `maxHeight` | the header stays visible while the body scrolls inside the table |
| `stickyFirstColumn` | for wide tables on handhelds |
| `mobileCard(row)` | custom phone card. The default card uses the first column as the heading and the others as label/value pairs |

```tsx
<DataTable
  data={students}
  columns={[
    { id: "name", header: "Student", cell: (s) => s.name, sortValue: (s) => s.name },
    { id: "attendance", header: "Attendance", align: "right", cell: (s) => `${s.attendance}%`, sortValue: (s) => s.attendance },
  ]}
  getRowId={(s) => s.id}
  getRowLabel={(s) => s.name}
  selectable
  bulkActions={(rows) => <Button size="sm">Message {rows.length}</Button>}
  rowActions={(s) => [{ label: "Remove from batch", tone: "danger", onSelect: remove }]}
  emptyState={<EmptyState title="No students yet" description="Share the batch invite link." action={<Button>Copy invite link</Button>} />}
/>
```

- Do: always pass `getRowLabel`, so checkbox and menu labels name the row.
- Do: keep cells short. Put details in the row's page (`onRowClick`) or in the phone card.
- Don't: put buttons in cells when a `rowActions` menu will do.

### List / ListItem (`list.tsx`)

A vertical list of rows (messages, classes, people).

- `List`: `variant?: 'divided' | 'inset' | 'card' | 'plain'` (default `divided`, for use inside a Card).
- `ListItem`: `title`, `description?`, `meta?`, `leading?` (avatar or icon), `trailing?` (badges or actions; they drop under the text on phones), `href?` (the whole row is a link, with a chevron), `onClick?` (the whole row is a button), `selected?`, `chevron?`.

```tsx
<List>
  <ListItem leading={<Avatar name="Aarav Patel" decorative />} title="Aarav Patel" description="Asked about heaps" meta="2 h ago"
    trailing={<Button size="sm">Reply</Button>} />
</List>
```

- Don't: put links or buttons in `trailing` when the row itself has `href` or `onClick`. Interactive elements can't be nested.

### FilterBar (`filter-bar.tsx`)

Search, filter chips (dropdowns with checkbox or radio options) and sort for lists and tables. Active values appear as removable chips with "Clear filters". On phones the controls wrap two to a row.

Props: `search?: { value, onValueChange, placeholder?, label?, debounceMs? }`, `filters?: FilterDef[]` (`{ id, label, options: { value, label, count? }[], value: string[], onChange, multiple? = true }`), `sort?: { value, options, onChange, label? }`, `showActive?`, `onClearAll?`, `actions?`, `resultLabel?` (announced politely, e.g. "12 students").

```tsx
<FilterBar
  search={{ value: q, onValueChange: setQ, placeholder: "Search students" }}
  filters={[{ id: "batch", label: "Batch", options: batchOptions, value: batches, onChange: setBatches }]}
  sort={{ value: order, options: [{ value: "name", label: "Name" }], onChange: setOrder }}
  resultLabel={`${rows.length} students`}
  actions={<Button variant="primary">Invite students</Button>}
/>
```

### Calendar views (`calendar-month.tsx`, `calendar-week.tsx`, `calendar-agenda.tsx`, `calendar-utils.ts`, `calendar-event.tsx`)

View primitives that render the `CalendarEvent[]` you pass in. They hold no data logic.

```ts
interface CalendarEvent { id: string; title: string; start: Date; end: Date;
  tone?: 'accent'|'info'|'warning'|'danger'|'success'|'neutral'|'data-1'…'data-6';
  variant?: 'solid' | 'planned';            // planned = dashed (not scheduled yet: planner rows, draft deadlines)
  subtitle?: string; href?: string; status?: string }
```

**Viewer locale and time zone.** Date components (`CalendarMonth`, `CalendarWeek`, `CalendarAgenda`,
`CalendarEventChip`, `CalendarGrid`, `DatePicker`, `DateTimePicker`) take `locale` from `ViewerLocaleProvider`
(`{ locale?, timeZone? }`, mounted by the teacher and student shells with `viewer.timeZone`), and their default
"today" / "now" is the wall clock in that zone (`wallClockIn(timeZone)`). Outside a provider they use the app defaults
(`en-IN`, `Asia/Kolkata`), never the device's own locale or zone — that is what made server and browser renders differ
(hydration mismatch). A `locale` prop still overrides. `useViewerLocale()` reads the provider in your own client
components (e.g. for `toLocaleDateString(locale, …)`).

- `CalendarMonth`: `month`, `events`, `onEventClick?`, `onDayClick?`, `selectedDate?` / `onSelectedDateChange?`, `weekStartsOn?` (default Monday), `locale?`, `renderEvent?`, `maxEventsPerDay?` (default 3; extra events go in a "+N more" popover), `today?`. On phones, days show dots and the selected day's events are listed under the grid.
- `CalendarWeek`: `weekStart`, `events`, `startHour?` (7), `endHour?` (22), `onEventClick?`, `onSlotClick?(start)` (each hour becomes an "Add at …" button), `now?` (draws the now line), `locale?`, `hourHeight?`. Overlapping events sit side by side. Phones show one day at a time, with day buttons.
- `CalendarAgenda`: `events`, `from?`, `days?` (14), `onEventClick?`, `renderActions?(event)` (e.g. "Start class"), `emptyState?`, `today?`, `locale?`. Only days that have events are listed.
- `CalendarEventChip`: one event (a link when `href` is set, a button when `onClick` is set). Its accessible name includes the time range and status. `variant` (default `event.variant ?? 'solid'`): `solid` = soft tone background with a coloured start bar; `planned` = dashed outline on the surface in the tone colour, and "Planned" is added to the accessible name when the event has no status (the dash isn't the only signal). `CalendarAgenda` draws planned rows dashed with "Planned" in the meta line.
- Helpers: `startOfWeek`, `addDays`, `addMonths`, `sameDay`, `sameMonth`, `monthMatrix`, `weekDays`, `eventsOnDay`, `layoutDayEvents`, `minutesFromMidnight`, `dateKey`, `formatTime`, `TONE_CLASSES`.

```tsx
<CalendarWeek weekStart={startOfWeek(today)} events={events} now={now} onSlotClick={(start) => openSchedule(start)} />
```

- Do: pass `today`/`now` from the server (in the viewer's time zone) so server and client render the same thing. The views use the runtime's local time zone, so convert dates to the viewer's zone before passing them in.
- Do: put the tone's meaning in a legend or in `status`. Colour is never the only signal.

### Charts (`chart-frame.tsx`, `bar-chart.tsx`, `line-chart.tsx`, `donut-chart.tsx`, `sparkline.tsx`, `chart-utils.ts`)

Lightweight charts for dashboards, coloured with the `--data-1…6` tokens. Every chart sits in a `ChartFrame` with a title, an optional `InfoTip`, a "Show as table" toggle and a data table that screen readers can always reach. Plots are `role="img"` with a text summary. Values and labels are always printed, never shown by colour alone: line series also get dash patterns.

- `BarChart`: `title`, `data?: { label, value, color? }[]` or `categories` + `series: { id, label, values, color? }[]`, `horizontal?` (best for long labels and phones), `valueFormat?`, `height?`, `description?`, `info?`, `actions?`, `hideTitle?`.
- `LineChart`: `series: { id, label, points: { x, y | null }[], color? }[]` (a `null` y leaves a gap), `yFormat?`, `xFormat?`, `area?`, `zeroBased?`, `height?`.
- `DonutChart`: `data: { label, value, color? }[]`, `centerLabel?` (defaults to the total), `centerCaption?`, `valueFormat?`, `size?`. The legend prints each value and percentage.
- `Sparkline`: `values`, `label` (required; used in the summary "from … to …, lowest …, highest …"), `tone?`, `area?`, `width?`, `height?`. No frame, so use it inline in tiles and cells.
- `ChartFrame`: wrap your own visualisation. Takes `title`, `table: { columns, rows }`, `description?`, `info?`, `actions?`.
- Colours: `ChartColor` = `data-1…6 | accent | success | warning | danger | info | neutral`.

```tsx
<BarChart title="Attendance by batch" info="Share of classes joined for 10+ minutes."
  data={[{ label: "DSA 7", value: 92 }, { label: "JEE B3", value: 78 }]} valueFormat={(v) => `${v}%`} />
```

- Don't: plot more than about 6 series or 12 bars. Split the chart, or use a table.
- Note: number formatting defaults to `en-IN` so server and client output match.


## App shells (`@/components/shell`)

Shells take all data as props (nav, user, workspaces). They never fetch, and never import `lib`, `features` or `db`.
Route layouts resolve the viewer and the gated nav on the server and pass it in.

### AppShell

Frame for `/teach`, `/learn`, `/institute/[orgSlug]` and `/admin`.

- **Desktop (≥ 901px):** sticky left sidebar (brand + role tag, workspace switcher, `NavList`, optional footer,
  collapse button) and a sticky top bar (command-palette search, `topbarSlot`, notifications, theme toggle, user menu).
- **Handheld (≤ 900px):** compact top bar (brand, role, search, notifications, menu), bottom tab bar (first four nav
  items + **More**), More sheet (the remaining pages, then account: user, workspace switcher, theme, account links,
  sign out). The menu button opens the same sheet with the account section first. Content is padded by `--mob-bottom`.
- Skip link to `#main`, `aria-current="page"` on the active item (longest matching `href` wins), ⌘K / Ctrl+K command
  palette built from the nav (plus `commandGroups`).
- Applies the workspace brand (`workspace.brandColor` > `workspace.brand` > `brand`/`brandColor` props) with `BrandStyle`.

| Prop | Type | Notes |
|---|---|---|
| `variant` | `'teacher' \| 'student' \| 'admin' \| 'institute'` | Role tag and default `homeHref` (`/teach`, `/learn`, `/admin`, `/institute`) |
| `nav` | `NavGroup[]` | `{ id?, label?, items: NavItem[] }`; already role- and feature-filtered |
| `user` | `ShellUser` | `{ name, email?, avatarUrl? }` |
| `workspace?` | `Workspace` | Active workspace `{ id, name, type: 'personal'\|'institute', role, roleLabel?, subtitle?, logoUrl?, brand?, brandColor? }` |
| `workspaces?` | `Workspace[]` | Everything the switcher lists (personal first, then institutes) |
| `onWorkspaceSwitch?` | `(id) => void \| Promise` | From a Server Component pass a **server action** (set cookie, revalidate) |
| `workspaceLinks?` | `AccountItem[]` | e.g. "Join an institute" |
| `accountItems?` | `AccountItem[]` | `{ label, href, icon? }` — Profile, Settings… |
| `onSignOut?` / `signOutHref?` | server action / URL | Sign out |
| `topbarSlot?` | `ReactNode` | Desktop top bar extras |
| `notifications?` | `ReactNode` | Usually `<NotificationBell>` |
| `assistant?` | `ReactNode` | Usually `<AssistantLauncher>` (only render it when the assistant feature is on) |
| `commandGroups?` | `CommandGroup[]` | Extra palette entries (href items are serialisable) |
| `sidebarFooter?` | `ReactNode` | stays at the bottom, e.g. the extension and app downloads |
| `sidebarFooterCollapsed?` | `ReactNode` | the same when the sidebar is narrow: icons only |
| `brand?`, `brandColor?` | `BrandPreset`, `string` | Used when there is no workspace brand |
| `homeHref?` | `string` | Overrides the variant default |
| `defaultSidebarCollapsed?` | `boolean` | Read the `debrief-sidebar` cookie (`SIDEBAR_COOKIE`) on the server to persist it |

`NavItem`: `{ id?, label, href, icon?: ReactNode | NavIconName, badge?: number | string, badgeTone?: 'neutral'|'accent'|'danger', match?: 'prefix'|'exact', external? }`.
Icons can be names from `NAV_ICONS` — lucide component names in PascalCase (`"Video"`, `"CalendarDays"`,
`"MessageSquare"`, `"Users"`, …), exactly what feature manifests declare — so manifests stay JSX-free and the shells
pass them straight through. `NAV_ICONS` is a typed map of only the icons nav uses (lucide is never imported wholesale);
adding a manifest icon means adding it there (`src/features/_platform/shell/nav.test.ts` fails on unknown names).
`isNavIconName(name)` checks a name.
Numeric badges are summed onto the More tab on phones. Use `match: "exact"` for a dashboard at the section root.

```tsx
// src/app/teach/layout.tsx (Server Component)
const ctx = await getTeacherContext();
return (
  <AppShell
    variant="teacher"
    nav={teacherNav(ctx)}                       // from feature manifests, gated
    user={{ name: ctx.user.name, email: ctx.user.email }}
    workspace={ctx.workspace}
    workspaces={ctx.workspaces}
    onWorkspaceSwitch={switchWorkspaceAction}  // server action
    accountItems={[{ label: "Profile", href: "/teach/profile", icon: "profile" }]}
    onSignOut={signOutAction}
    notifications={<NotificationBell count={unread}><NotificationList /></NotificationBell>}
    assistant={assistantOn ? <AssistantLauncher><AssistantPanel /></AssistantLauncher> : null}
  >
    {children}
  </AppShell>
);
```

### WorkspaceSwitcher

Personal workspace + institutes with role labels, check on the current one, pending spinner while `onSwitch` runs.
Props: `workspaces`, `activeId?`, `onSwitch?(id)`, `links?`, `appearance: 'sidebar' | 'compact'`.
Without a second workspace or `onSwitch` it renders a static label. `workspaceRoleLabel(ws)` gives the label text.

### UserMenu

Avatar button → name/email, account links, Theme (Light/Dark/System radio items), Sign out (with pending text).
Props: `user`, `items?`, `onSignOut?`, `signOutHref?`, `showTheme?` (true), `appearance: 'full' | 'compact'`.

### NotificationBell

Bell `IconButton` with a count badge (`9+` over `max`), accessible name "Notifications, N unread", popover content
passed as children (an "all caught up" line when empty). Props: `count`, `max` (9), `children`, `open?`, `onOpenChange?`.

### AssistantLauncher

Floating "Assistant" pill bottom-right (icon-only on phones) that sits above the tab bar via `--mob-bottom`.
Desktop: a non-modal 400px panel anchored above the button (the page stays usable; Escape closes). Phone: a modal
full-height bottom sheet. Props: `children` (panel body), `label`, `title`, `subtitle`, `open?`, `defaultOpen?`, `onOpenChange?`.

### AuthLayout

Server-safe centered card for sign in/up, invites, verify and reset: brand, optional `orgName` eyebrow, `title`,
`description`, `children`, `footer`, `brand`/`brandColor` (apply an institute's colour on its invite page), `size: 'sm'|'md'`.

### OnboardingLayout

Multi-step setup: vertical `Stepper` on desktop, "Step 2 of 4" + progress bar on phones, `title`, `description`,
`children`, `actions` (sticky at the bottom on phones), optional `aside` (e.g. live monthly price), `topRight`.

### Also exported

`BrandLogo`, `BrandMark`, `NavIcon`, `NAV_ICONS`, `MobileTabBar` (used by AppShell), `SHELL_HOME`,
`SHELL_VARIANT_LABELS`, `WORKSPACE_ROLE_LABELS`, types `ShellVariant`, `ShellUser`, `Workspace`, `WorkspaceRole`,
`AccountItem`, `NavGroup`, `NavItem`.

## Accessibility checklist

Before you ship a screen:

- [ ] Every control has a visible label (`Field`) or an accessible name (`IconButton label`, `aria-label`).
- [ ] Focus is visible on everything interactive; tab order follows the reading order; no keyboard traps.
- [ ] Dialogs and sheets trap focus, close on Escape and return focus to the trigger (Radix does this — don't fight it).
- [ ] Colour is never the only signal: statuses have text/icons, chart series have labels/dash patterns, errors have text.
- [ ] Text contrast ≥ 4.5:1 (use `ink`/`ink-2`/`ink-3`, `accent-ink` for accent text, `-soft` + strong pairs).
- [ ] Errors are inline (`aria-invalid` + `aria-describedby`, via `Field`/`FormField`), focus moves to the first one,
      and a toast confirms the outcome.
- [ ] Loading regions announce (`Skeleton` presets use `role="status"`), buttons in flight use `loading` (`aria-busy`).
- [ ] Touch targets ≥ 40px under 900px; nothing important is hover-only.
- [ ] Works at 360px with no horizontal page scroll (tables scroll inside their container).
- [ ] Headings are in order (one `h1` per page from `PageHeader`), landmarks present (`main`, `nav`).
- [ ] Motion is decorative only and stops under `prefers-reduced-motion`.
- [ ] Charts have a text/table alternative (`ChartFrame` provides one).

## Tests

- `npm run test:ui` runs `vitest.ui.config.mts` (jsdom, React plugin, `@` alias, setup in `src/components/test/setup.ts`).
  It covers `src/components/**/*.test.{ts,tsx}`.
- Helpers: `renderUI(ui)` (wraps providers, returns `user` from `@testing-library/user-event`) and `mockViewport(width)`
  for phone layouts, in `src/components/test/render.tsx`.
- Integrator note: to run with platform tests under `npm run test`, add this file as a Vitest project
  (`test.projects: ['vitest.config.ts', 'vitest.ui.config.mts']`). Vitest prints a harmless warning that the config is
  ESM loaded as CommonJS because `package.json` has no `"type": "module"`.

## Decisions

- **Cookies, not localStorage, for theme/brand** (`debrief-theme`, `debrief-brand`): the inline script applies them
  before paint, and the server can read them later without changing storage. The root layout does not read cookies
  (that would make every route dynamic under Cache Components).
- **`data-theme` holds the resolved theme**; the preference lives only in the cookie. CSS needs one selector per theme.
- **Tailwind's colour palette is removed** so only semantic tokens compile. Breakpoints are redefined to the
  prototype's (641px, 901px) so `max-sm:` = phone and `max-md:` = handheld.
- **Brand presets exist twice** (CSS for `data-brand`, TS for `BrandStyle`); a test keeps them in sync and checks contrast.
- **An explicit workspace brand pins the accent** (even `teal`), so institutes look the same for everyone in them;
  the user's own preset applies only where no organisation brand is set.
- **Org colour derivation is contrast-first**: a light brand colour is darkened until it reads on white (and lightened
  on dark), so the result may differ from the raw hex. That is intentional.
- **`ink-3` is darker than the prototype** (`#5f6f6a`) to meet 4.5:1 for small text; `line-strong` is darker for
  input borders.
- **Workspace switching and sign out are props** (server actions), so shells stay free of `lib` imports.
- **Assistant panel is non-modal on desktop** (the teacher keeps working on the page) and modal on phones.
- **Markdown** uses `react-markdown` + `remark-gfm` with raw HTML skipped and URLs allow-listed; no
  `dangerouslySetInnerHTML` anywhere except `BrandStyle` (validated hex only) and the theme script (constant).
- **Calendars** render in the runtime time zone; pass dates already converted to the viewer's zone and a fixed
  `today`/`now` from the server to avoid hydration differences.
- **Gallery** lives at `/dev/ui` (and `/dev/ui/shell?variant=…`), both `notFound()` in production builds.
- `@types/node` was bumped to 26 to match the Node 26 runtime (Vitest 5 requires ≥ 22).
