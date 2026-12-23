---
name: wahome-admin-ui
description: The Wahome Foundation Student Center design system — colour tokens, type, spacing and component recipes for its staff admin UI. Use when building, restyling or reviewing any screen in Student Center or another Wahome Foundation admin tool, when a change must "match Student Center", or when deciding what a table, status badge, dialog, ⋯ menu, empty state or page header should look like in a Wahome admin app. Not for the public wahomefoundation.com website.
---

# Wahome Foundation admin UI

The house style for Wahome Foundation staff tools: Student Center and anything
built to sit beside it under `wahomefoundation.com/admin`. Use it to make a new
screen indistinguishable from the existing ones.

**This skill is for matching an established system, not inventing one.** If the
brief is a brand-new product with its own identity, use the `frontend-design`
skill instead. If it is a Wahome admin screen, every default below wins over a
general aesthetic instinct.

Full reference, with every source file named: `docs/design-system.md` in the
student-center repo. Read it when a recipe here is not enough.

## The system in one paragraph

A flat, printed-page system. Panels have no border, no background and no
shadow — sections are separated by hairline rules and generous space. Colour is
spent on status and on two photographic bands, nowhere else. Shadows appear
only on things that actually float: menus, dialogs, sheets, toasts, the bulk
bar. Two typefaces: Andika for headings, Hanken Grotesk for everything else.
Deep leaf green is the only strong colour in the chrome. No dark mode.

## Tokens

Defined on `:root` in `src/app/globals.css` and re-exported through
`@theme inline`, so each has a Tailwind name. **Never hard-code a hex in a
component.**

### Core

| Hex | Tailwind | Use |
| --- | --- | --- |
| `#FFFFFF` | `bg-background` | Page |
| `#14291D` | `text-foreground` | Body text (near-black, green cast) |
| `#FFFFFF` | `bg-card` | Raised white: menus, dialogs, sheets, inputs |
| `#17523A` | `bg-primary` / `text-primary` | Deep leaf green: primary button, active nav, links, scores |
| `#FFFFFF` | `text-primary-foreground` | On primary |
| `#EEF5E6` | `bg-secondary` | Pale green panel, secondary button |
| `#F1F5EE` | `bg-muted` | Row hover, skeleton, progress track, menu hover |
| `#55665B` | `text-muted-foreground` | Secondary text, table heads, resting icons |
| `#A8321F` | `text-destructive` / `bg-destructive` | Delete, errors |
| `#DCE5D8` | `border-border` | Every hairline and divider |
| `#B9C7B8` | `border-input` | Field borders — darker than `border-border`, on purpose |
| `#1890B8` | `ring-ring` | Focus ring. Off-palette hue so focus never reads as selection |

### Brand accents

| Hex | Tailwind | Use |
| --- | --- | --- |
| `#39B6E6` | `bg-sky` | Photographic bands. Scholar portraits were shot on this exact blue, so photo and ground join into one picture — do not retune it |
| `#DDF1FA` | `bg-sky-soft` | Avatar placeholder, "Reviewed", info toast |
| `#E1F0D0` | `bg-leaf-soft` | Success badge, success toast |
| `#FFC94A` | `bg-marigold` | "Pending", rank chip, warning |
| `#FBE3DE` | `bg-brick-soft` | "Rejected", error toast, inline form error |

Sidebar tokens are separate and used as `bg-[var(--sidebar-bg)]`:
`--sidebar-bg #EEF5E6`, `--sidebar-muted #3F5447`, `--sidebar-hover #DFECD2`,
`--sidebar-accent #17523A`, `--sidebar-active transparent` (the active pill is
drawn by framer-motion, not by this token).

`#17523A` and `#EEF5E6` are also repeated as literals in `src/app/layout.tsx`
(`themeColor`) and `src/app/manifest.ts`. Change a brand colour, change those.

### Status colours — the only five

From `getStatusConfig` in `src/lib/utils.ts`. Do not invent a sixth.

- selected → `bg-primary text-primary-foreground`
- reviewed → `bg-sky-soft text-foreground`
- pending → `bg-marigold text-foreground`
- rejected → `bg-brick-soft text-destructive`
- unknown → `bg-muted text-muted-foreground`

Scores are **not** traffic-lit: `getScoreColor` ignores the value and always
returns `text-primary`. Keep it.

## Type

- `font-heading` = **Andika** 400/700 (`--font-andika`). `h1`–`h3` get it
  automatically from the base layer, with `text-wrap: balance`. Add the class
  by hand only on a non-heading element — a big number, a name in the photo
  band.
- `font-sans` = **Hanken Grotesk** variable 100–900 (`--font-hanken`). Body.
- Both are local woff2 via `next/font/local`. No external font request.

Scale as used: `text-[11px]` micro-help · `text-xs` 12 badges, pills, meta ·
`text-[13px]` table heads only · `text-sm` 14 the workhorse (body, buttons,
inputs, menu items) · `text-[15px]` sidebar nav, tabs, dashboard lede ·
`text-lg` 18 card titles · `text-xl` 20 dialog titles · `text-2xl` 24 sub-page
`h1` · `text-3xl` 30 section `h1` · `text-4xl` 36 dashboard `h1` and profile
names at `sm:`.

**Two title sizes with different meanings:** `text-3xl font-bold` for a page a
sidebar entry points at; `text-2xl font-bold` for a page reached from inside
one (form, detail sub-page, folder). Weights: `font-medium` labels and buttons,
`font-semibold` names and initials, `font-bold` headings. Nothing below 400.
`tabular-nums` on any column of digits.

## Spacing, radius, shadow, motion

- **Page frame:** `<main className="flex-1 p-6 lg:p-8 space-y-6">`, capped by
  kind — forms `max-w-2xl`, team `max-w-3xl`, detail `max-w-5xl`, lists
  uncapped. Only the dashboard pads per-section, because its band bleeds.
- **Rhythm:** `space-y-6` between sections · `space-y-4` inside a card ·
  `space-y-1.5` label→control · `gap-1.5` icon→label · `gap-2` button→button ·
  `gap-4` grid columns.
- **Radius** (from `--radius: 0.375rem`): `rounded`/`rounded-sm` 4px status
  pills and menu items · `rounded-md` 6px buttons, inputs, avatars, menus,
  toasts · `rounded-lg` 10px dialogs and sheets · `rounded-full` the account
  avatar, and nothing else.
- **Shadow:** overlays only — `shadow-md` menus, `shadow-lg` bulk bar and
  toasts, `shadow-xl` dialogs, `shadow-2xl` sheets. A shadow on a non-floating
  element is a bug.
- **Motion:** `transition-colors duration-150` on buttons, Radix fade+zoom on
  overlays, one framer-motion `layoutId` for the active nav pill. No entrance
  animations on sections or cards. `prefers-reduced-motion` is honoured
  globally.
- **Focus:** `focus-visible:ring-2 focus-visible:ring-ring`, plus
  `ring-offset-2` on a coloured ground, switching to
  `focus-visible:ring-inset focus-visible:ring-foreground` on the sky bands.

## Component recipes

### Page header

```tsx
<div className="flex flex-wrap items-end justify-between gap-4">
  <div>
    <h1 className="text-3xl font-bold">Applicants</h1>
    <p className="mt-0.5 text-sm text-muted-foreground">
      {filtered.length} of {all.length} applicants
    </p>
  </div>
  <div className="flex flex-wrap items-center justify-end gap-2">
    <Button variant="outline" className="gap-1.5">
      <Download aria-hidden="true" className="h-4 w-4" /> Export
    </Button>
    <Button asChild>
      <Link href="/applicants/new" className="flex items-center gap-1.5">
        <UserPlus className="h-4 w-4" /> New applicant
      </Link>
    </Button>
  </div>
</div>
```

Subtitle always states a count, and "N of M" when filters are on. Exactly one
`default` button, always rightmost; everything else `outline`.

Sub-page header instead: ghost back button with `ArrowLeft` in muted text, a
`<Separator orientation="vertical" className="h-4" />`, `h1` at `text-2xl`, and
the save/edit action on the right.

### Sidebar and top bar

Sidebar: `sticky top-0 h-screen w-16 lg:w-60 bg-[var(--sidebar-bg)] px-2 lg:px-3`.
Items `h-11 rounded-md text-[15px]`, `justify-center lg:justify-start`, labels
`hidden lg:inline`, icons lucide `h-[18px] w-[18px]`. Each item carries
`title`, `aria-label` and `aria-current`. The active pill is an absolutely
positioned `motion.span` with `layoutId="sidebar-active"` and `bg-primary`;
icon and label need `relative` to sit above it. **No hamburger and no mobile
drawer** — below `lg` it is a permanent icon rail.

Top bar: `sticky top-0 z-30 h-14 border-b border-border bg-background/90 px-6
backdrop-blur lg:px-8`, contents right-aligned, containing only the account
avatar menu. No title, no breadcrumb, no search.

### Toolbar

`flex flex-wrap items-center gap-3`. Search is `relative w-full max-w-sm` with a
`Search` icon at `left-3 top-1/2 -translate-y-1/2` and `pl-9` on the input;
filter selects beside it at fixed widths. Use `ListToolbar` / `ListSearch`.

### Table

No outer border, no zebra. Wrapper `overflow-x-auto border-b border-border`;
head `h-10 px-4 text-[13px] font-medium text-muted-foreground`; cell
`px-4 py-3`; row `border-b border-border hover:bg-muted/40`.

- `w-10` checkbox column, `w-10` `tabular-nums text-xs` row number, `w-10` `⋯`
  column whose header is an `sr-only` "Actions".
- Rows clickable: `group cursor-pointer hover:bg-muted`, `tabIndex={0}`,
  Enter/Space opens the detail sheet, handler bails on
  `(event.target as HTMLElement).closest("a,button")`, checkbox cell calls
  `stopPropagation`.
- Sortable head = a `<button>` inside the `<th>`, `aria-sort` on the `<th>`,
  chevron only on the active column.
- **Columns drop, never shrink:** `hidden md:table-cell` →
  `hidden lg:table-cell` → `hidden xl:table-cell`. Identity, score, status and
  the menu survive on a phone.
- Primary cell: 32px `ApplicantAvatar` + name + one muted secondary line,
  `gap-2.5`, everything `truncate` inside `min-w-0`.

### Status badge

```tsx
<span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${status.className}`}>
  {status.label}
</span>
```

or `<Badge variant="success">`. Prefer `Badge` for new work. Colours come from
`getStatusConfig` — never pick one by hand.

### Buttons

`default` primary green, `outline` for the rest of a header,
`ghost` for back links and in-table icon triggers, `variant="outline"
className="text-destructive hover:text-destructive"` for a dangerous action in
a header or bulk bar, solid `destructive` only for the confirm inside a dialog.
`asChild` + `Link` rather than a button inside an anchor. Busy state: swap the
leading icon for `<Loader2 className="h-4 w-4 animate-spin" />` and the label
for a present participle with an ellipsis character — "Saving…", "Deleting…".

### Forms

`Card` groups, it does not frame: `bg-transparent shadow-none`, `CardHeader` a
`border-b border-border pb-3 pt-2` rule, `CardTitle` an `h2` at
`text-lg font-bold`.

```tsx
<div className="space-y-1.5">
  <Label htmlFor="first-name">First name *</Label>
  <Input id="first-name" value={form.firstName} onChange={…} placeholder="Wanjiku" />
</div>
```

Two-up with `grid grid-cols-2 gap-4`, no breakpoint. Required = trailing `*` in
the label. Placeholders are real Kenyan examples ("Wanjiku", "Nyeri High
School"), never "e.g. …". Errors
`rounded-md bg-brick-soft px-4 py-2 text-sm text-destructive`, notices
`role="status"`, errors `role="alert"`.

### Dialogs

Overlay `bg-foreground/50`. Content `max-w-lg gap-4 rounded-lg bg-card p-6
shadow-xl`. Destructive confirmation: title
`flex items-center gap-2 text-destructive` with `AlertTriangle h-5 w-5` that
**names the exact count**; body says what goes and what survives, ending
`<span className="font-medium text-foreground">This cannot be undone.</span>`;
footer right-aligned `gap-2`, Cancel `outline` then solid `destructive` whose
label repeats the count; no closing while `busy`.

### Sheets

`SheetContent` = centred modal for a row quick-view. `SideSheetContent` =
right-edge drawer for a settings panel. Title `text-2xl font-bold pr-8` with a
`SheetDescription` wired through `aria-describedby`.

### ⋯ menus

`min-w-[8rem] rounded-md border border-border bg-card p-1 shadow-md`, items
`rounded-sm px-2 py-1.5 text-sm focus:bg-muted`. Row trigger is
`variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground"` with
`MoreHorizontal` and `aria-label="More actions"`. Order View → Edit →
separator → Delete (`text-destructive`), each item a lucide icon plus a
one-word label. Two or more record actions on a detail page → `ManageMenu`
(keep its `modal={false}`). One action → a plain button that says what it does,
not a menu.

### Bulk bar and toasts

Bulk bar: `sticky bottom-4 z-20 … rounded-md border border-border bg-card px-4
py-3 shadow-lg`, `role="region"` + `aria-label`, count `aria-live="polite"`,
ghost "Clear selection", `ml-auto` actions at `size="sm"` with `h-3.5` icons,
delete last and superadmin-only (hidden *and* re-checked server-side).

Toasts: bottom-right, `aria-live="polite"`, 7s, three tones — `bg-leaf-soft` +
`CheckCircle2`, `bg-brick-soft` + `AlertTriangle`, `bg-sky-soft` + `Info`.
Every bulk result, partial success included, goes to a toast.

### Empty states

Filtered list: one cell, `colSpan={n} className="py-12 text-center
text-muted-foreground"`, "No scholars found." plus a `text-primary underline`
link to create. Nothing-yet section: a single muted sentence naming the next
step. No illustrations, no cards, no exclamation marks.

### Photos

`ApplicantAvatar` (`rounded-md bg-sky-soft`, 32/44/112px, initials at 0.32× the
box), `Portrait` (`bg-sky`, fill, 600px variant), `ProfileBand` (240px portrait
+ `text-3xl sm:text-4xl` name). All square, all `object-top`. Always
`unoptimized` with an explicit `width`/`height` or `sizes` — `/api/files` needs
the session cookie, which Next's optimiser does not send, so the stored WebP
thumbnail *is* the optimisation. Request sizes with `photoVariantUrl(url, 128 |
600)`.

### Mobile

Four moves, nothing else: sidebar → 64px rail at `lg`; padding steps up
(`p-6 lg:p-8`); table columns drop at `md`/`lg`/`xl`; header and toolbar rows
`flex-wrap`. Form grids stay two-up at every width.

## Do

- Use token classes (`bg-primary`, `text-muted-foreground`, `border-border`).
- Reuse `src/components/ui/*` before writing new markup; extend a primitive
  rather than forking it.
- Put colour on status and photographs; leave the rest of the page white.
- Give every icon-only control an `aria-label`, every decorative icon
  `aria-hidden="true"`.
- Name the exact count in any destructive confirmation.
- State a count in a page subtitle, and "N of M" under a filter.
- Drop table columns at breakpoints instead of letting them squash.
- Write sentence-case labels and real example placeholders.
- Use the ellipsis character in busy labels: "Saving…".

## Don't

- Don't hard-code a hex, or add a colour that is not a token.
- Don't add a border, background or shadow to `Card` — it is a grouping device.
- Don't use `shadow-*` on anything that is not an overlay.
- Don't add dark mode, `dark:` variants, or a theme toggle.
- Don't invent a sixth status colour, or traffic-light a score.
- Don't use ALL CAPS labels, or accent one word of a heading in a second
  colour.
- Don't add section entrance animations, hover lifts, or gradients.
- Don't add a hamburger or a mobile drawer — the rail is the mobile nav.
- Don't put a title or breadcrumb in the top bar; it belongs to the page.
- Don't hide a single action behind a "Manage" menu.
- Don't use emoji as UI chrome (`getRankMedal` is the one sanctioned exception).
- Don't reach for a new dependency: Radix + lucide + `cva` + `cn` cover it.
- Don't touch Firestore or Storage from a component — server action or API
  route.

## "Match Student Center" checklist

Before calling a screen done:

1. **Frame** — `flex-1 p-6 lg:p-8 space-y-6` with the right `max-w-*` for its
   kind?
2. **Title** — `text-3xl` for a sidebar section, `text-2xl` for a sub-page, and
   a counting subtitle under it?
3. **Actions** — exactly one `default` button, rightmost; the rest `outline`;
   destructive as outline-with-red-text outside a dialog?
4. **Flatness** — no stray border, background or shadow on a non-overlay?
5. **Colour** — every colour a token; status straight from `getStatusConfig`;
   white everywhere colour is not carrying meaning?
6. **Type** — nothing off the scale in §Type; headings bold; digits
   `tabular-nums`?
7. **Rules** — sections divided by `border-border` hairlines, not by cards?
8. **Rhythm** — `space-y-1.5` label→control, `gap-1.5` icon→label, `gap-2`
   between buttons?
9. **Empty** — a `py-12` centred muted line with a next-step link, not an
   illustration?
10. **Busy** — spinner swap plus a present-participle label with "…"?
11. **Feedback** — results, partial ones included, go to a toast; notices
    `role="status"`, errors `role="alert"`?
12. **Destructive** — exact count in the title and the confirm label, "This
    cannot be undone.", no close while busy, and a server-side role re-check?
13. **Keyboard** — tab through it: everything reachable, ring visible, row
    Enter/Space works, nested link does not double-fire?
14. **Narrow** — at 390px: rail visible, nothing clipped, columns dropped not
    squashed, header wrapped?
15. **Checks** — `pnpm lint` and `npx tsc --noEmit` clean.

## Before/after screenshot routine

Student Center needs a staff session for every page but `/login`, so use real
Chrome with the signed-in profile — `claude-in-chrome`, not a headless shot.

1. `pnpm dev`, then open **`http://localhost:3000/admin/scholarships`** — the
   app is mounted under that base path in development too, so the dev server
   root is a 404.
2. In a tab you created (never one the user is working in), sign in once; the
   `__session` cookie is scoped to the base path.
3. **Before:** capture every screen the change touches, at **1440×900** and
   **390×844**, on the current code. Save as
   `<screen>-<width>-before.png` in the session scratchpad.
4. Make the change.
5. **After:** reload and capture the same screens at the same two widths and
   the same scroll positions, as `<screen>-<width>-after.png`.
6. Compare pair by pair against the checklist above, looking specifically for:
   a shadow or border that appeared on a non-overlay; a colour that is not a
   token; a heading that changed size; spacing that broke the `space-y-6`
   rhythm; a table column that squashed instead of dropping; a focus ring that
   vanished or changed hue.
7. Also walk it once with the keyboard only, and once with
   `prefers-reduced-motion` on.
8. Report with the pairs side by side and name what changed; if a before/after
   pair should look identical (a refactor), say so explicitly.

Anything with a destructive confirmation: screenshot the dialog, do not confirm
it. Never click "Clear applicants", "Delete selected" or a row delete against
real data.
