# Student Center design system

The visual system as it exists in the code, not as anyone wishes it were. Every
token and recipe below is read off `src/app/globals.css` and the components in
`src/components/`, with the source file named. If the code and this document
disagree, the code is right and this document is stale — fix it.

The single short version: **a flat, printed-page system.** Almost nothing is a
floating card. Panels have no border and no shadow; sections are separated by
hairline rules and generous space. Colour is spent on status and on the two
photographic bands, and nowhere else. Shadows appear only on things that
genuinely float above the page — menus, dialogs, toasts, the bulk bar.

---

## 1. Colour

All colours are CSS custom properties on `:root` in
[globals.css](../src/app/globals.css), re-exported into Tailwind through
`@theme inline`, so every one has a Tailwind utility name. There is **no dark
mode** and no `prefers-color-scheme` block: do not add dark variants.

### Core tokens

| Token | Hex | Tailwind | Used for |
| --- | --- | --- | --- |
| `--background` | `#FFFFFF` | `bg-background` | Page |
| `--foreground` | `#14291D` | `text-foreground` | Body text, near-black with a green cast |
| `--card` | `#FFFFFF` | `bg-card` | Menus, dialogs, sheets, inputs — the *raised* white, not the page |
| `--card-foreground` | `#14291D` | `text-card-foreground` | Text on those |
| `--primary` | `#17523A` | `bg-primary` `text-primary` | Deep leaf green: primary buttons, active nav, links, score figures, avatar chip |
| `--primary-foreground` | `#FFFFFF` | `text-primary-foreground` | Text on primary |
| `--secondary` | `#EEF5E6` | `bg-secondary` | Pale green panel: login left pane, secondary buttons |
| `--secondary-foreground` | `#14291D` | `text-secondary-foreground` | |
| `--muted` | `#F1F5EE` | `bg-muted` | Row hover, skeletons, progress track, menu item hover |
| `--muted-foreground` | `#55665B` | `text-muted-foreground` | Secondary text, table heads, icons at rest |
| `--accent` | `#17523A` | `bg-accent` | Same value as primary; no component uses it, so reach for `primary` instead |
| `--destructive` | `#A8321F` | `text-destructive` `bg-destructive` | Brick red: delete, errors |
| `--destructive-foreground` | `#FFFFFF` | | |
| `--border` | `#DCE5D8` | `border-border` | Every hairline rule and divider |
| `--input` | `#B9C7B8` | `border-input` | Input, select and checkbox borders — darker than `--border` on purpose, so fields read as fields |
| `--ring` | `#1890B8` | `ring-ring` | Focus ring. Deliberately a different hue from everything else, so focus is never mistaken for selection |
| `--radius` | `0.375rem` | — | Base for the radius scale |

Checkboxes inside the hardship-flag lists are native inputs tinted with
Tailwind's `accent-primary` (the CSS `accent-color` property) rather than the
styled [`Checkbox`](../src/components/ui/checkbox.tsx) — see
`src/app/applicants/new/page.tsx` and `EditApplicantClient.tsx`. Use the styled
component for anything new; `accent-primary` is the shortcut for a dense list
of flags.

`*` gets `border-color: var(--border)` in the base layer, so a bare
`border` / `border-b` is already the right colour; `border-border` is
belt-and-braces and appears throughout.

### Brand accents

Both come from the Wahome Foundation logo. `--sky` is the studio backdrop the
scholar portraits were shot against, which is the whole reason the dashboard
band and the detail portraits work — photo and background join into one picture.

| Token | Hex | Tailwind | Used for |
| --- | --- | --- | --- |
| `--sky` | `#39B6E6` | `bg-sky` | Dashboard class-photo band, `Portrait` backdrop |
| `--sky-soft` | `#DDF1FA` | `bg-sky-soft` | Avatar placeholder tile, "Reviewed" status, info toast |
| `--leaf-soft` | `#E1F0D0` | `bg-leaf-soft` | Default/success badge, success toast, reset notice |
| `--marigold` | `#FFC94A` | `bg-marigold` | "Pending" status, rank chip, warning badge |
| `--brick-soft` | `#FBE3DE` | `bg-brick-soft` | "Rejected" status, error toast, inline form error |

### Sidebar tokens

The sidebar is themed separately so it can be retuned without touching the
page. Used as `bg-[var(--sidebar-bg)]` etc., not as Tailwind colour names.

| Token | Hex | Note |
| --- | --- | --- |
| `--sidebar-bg` | `#EEF5E6` | Same as `--secondary` |
| `--sidebar-fg` | `#14291D` | |
| `--sidebar-muted` | `#3F5447` | Inactive nav label — darker than `--muted-foreground` for contrast on the green |
| `--sidebar-active` | `transparent` | The active pill is painted by a framer-motion layer, not this |
| `--sidebar-hover` | `#DFECD2` | |
| `--sidebar-border` | `#DFECD2` | |
| `--sidebar-accent` | `#17523A` | |

`themeColor` in [layout.tsx](../src/app/layout.tsx) and `theme_color` /
`background_color` in [manifest.ts](../src/app/manifest.ts) repeat `#17523A`
and `#EEF5E6` as literals. Change a brand colour and you must change those too.

### Status colour map

One function owns applicant status colour:
`getStatusConfig` in [utils.ts](../src/lib/utils.ts). Each status has a
`className` (pill) and a `dot`.

| Status | Pill | Reads as |
| --- | --- | --- |
| `selected` | `bg-primary text-primary-foreground` | Solid green — the only filled-dark pill |
| `reviewed` | `bg-sky-soft text-foreground` | |
| `pending` | `bg-marigold text-foreground` | |
| `rejected` | `bg-brick-soft text-destructive` | |
| fallback | `bg-muted text-muted-foreground` | |

Scholar and beneficiary lists keep their own `STATUS_CONFIG` maps in
`ScholarsClient.tsx` / `BeneficiariesClient.tsx`, and the dashboard its own
`STAGES` array — all drawn from the same five recipes above.

`getScoreColor` and `getScoreBarColor` deliberately **ignore** the score and
always return `text-primary` / `bg-primary` (`void score;` is in the body).
Scores are not traffic-lit. Leave it that way unless someone asks.

---

## 2. Type

Two local woff2 faces, declared with `next/font/local` in
[layout.tsx](../src/app/layout.tsx), served from `src/app/fonts/`. No webfont
request leaves the origin.

| Family | Variable | Tailwind | Role |
| --- | --- | --- | --- |
| **Andika** 400/700 | `--font-andika` | `font-heading` | Headings. Drawn for new readers; its name is Swahili for "write" |
| **Hanken Grotesk** variable 100–900 | `--font-hanken` | `font-sans` | Everything else |

`h1, h2, h3` get `font-family: var(--font-heading)` and `text-wrap: balance`
from the base layer in `globals.css` — so a heading rendered as `<h1>` is
already Andika and you only add `font-heading` on a non-heading element (a big
number, a scholar's name in the photo band).

### Scale, as actually used

| Class | px | Where |
| --- | --- | --- |
| `text-[11px]` | 11 | Micro-help under file inputs, character counters |
| `text-xs` | 12 | Badges, pills, table meta, row counters, menu labels |
| `text-[13px]` | 13 | `TableHead` only |
| `text-sm` | 14 | The workhorse: body, buttons, inputs, menu items, descriptions |
| `text-[15px]` | 15 | Sidebar nav, `TabsTrigger`, dashboard lede and empty copy |
| `text-base` | 16 | `size="lg"` button, sidebar wordmark |
| `text-lg` | 18 | `CardTitle`, scholar name in the photo band, login lede |
| `text-xl` | 20 | `DialogTitle`, dashboard score figure |
| `text-2xl` | 24 | Form/sub-page `h1`, dashboard section `h2`, sheet title |
| `text-3xl` | 30 | List and detail `h1`, dashboard stage figures |
| `text-4xl` | 36 | Dashboard `h1` and `ProfileBand` name at `sm:` and up; login wordmark |
| `text-5xl` | 48 | Two places only: the applicant detail score figure, and the login wordmark at `lg:` |

Weights in play: `font-medium` (labels, buttons, pills, table heads),
`font-semibold` (avatar initials, dashboard list names, menu labels),
`font-bold` (every heading). Nothing lighter than 400 is used.

Two page-title sizes, and they mean different things: **`text-3xl`** for a
section a sidebar entry points at, **`text-2xl`** for a page you reached from
inside one (a form, a detail sub-page, a folder). Keep that distinction.

Numerals: `tabular-nums` on the row counter column so digits do not jitter
between rows.

---

## 3. Spacing, radius, shadow, motion

**Page frame.** Every page is
`<main className="flex-1 p-6 lg:p-8 space-y-6">`, narrowed with a max width by
kind: forms `max-w-2xl`, team `max-w-3xl`, detail pages `max-w-5xl`, lists
unbounded. The dashboard is the one exception — it pads per section
(`px-5 sm:px-8 lg:px-10`) because its photo band must bleed to both edges.

**Rhythm.** `space-y-6` between page sections, `space-y-4` inside a card,
`space-y-1.5` between a `Label` and its control, `gap-1.5` between a button's
icon and its text, `gap-2` between buttons in a row, `gap-4` between grid
columns in a form.

**Radius** — all derived from `--radius: 0.375rem` in `@theme inline`:

| Class | Value | Used for |
| --- | --- | --- |
| `rounded-sm` / `rounded` | 0.25rem (4px) | Status pills, menu items, focusable inline text |
| `rounded-md` | 0.375rem (6px) | Buttons, inputs, selects, avatars, menus, bulk bar, toasts |
| `rounded-lg` | 0.625rem (10px) | Dialogs, sheets, the large `Portrait` |
| `rounded-xl` | 0.875rem (14px) | Defined, unused |
| `rounded-full` | — | Account avatar only |

Status pills at 4px and buttons at 6px is intentional: a pill is a label, a
button is a target.

**Shadow.** Five uses in the whole app, and all of them are overlays:
`shadow-md` (dropdown, select), `shadow-lg` (sub-menu, bulk action bar, toast),
`shadow-xl` (dialog), `shadow-2xl` (sheet, side sheet), `shadow-none`
(explicitly, on `Card`). **A shadow on something that is not floating is a
bug.**

**Motion.** `transition-colors duration-150` on buttons; `transition-opacity`
on the avatar and close buttons; `duration-500` on the progress bar; Radix's
`data-[state]` fade/zoom on every overlay; one framer-motion `layoutId`
(`sidebar-active`, spring `stiffness: 520, damping: 42`) sliding the active nav
pill. `MotionConfig reducedMotion="user"` wraps the sidebar and
`@media (prefers-reduced-motion: reduce)` in `globals.css` flattens every
animation and transition to 0.01ms. Do not add entrance animations to sections
or cards.

**Focus.** `focus-visible:ring-2 focus-visible:ring-ring` everywhere, plus
`focus-visible:ring-offset-2` on anything sitting on a coloured ground
(buttons, checkbox, avatar). On the two photographic bands it switches to
`focus-visible:ring-inset focus-visible:ring-foreground`, because a cyan ring
on cyan is invisible. Every interactive element is reachable and visibly
focused — that is not negotiable.

---

## 4. Component recipes

### Shell — [AppShell.tsx](../src/components/layout/AppShell.tsx)

`<body className="h-full flex">` holds the sidebar and a scrolling column. The
login page short-circuits the shell entirely (`usePathname() === "/login"`
returns bare children), which is why login can be a full-bleed two-pane layout.

### Sidebar — [Sidebar.tsx](../src/components/layout/Sidebar.tsx)

`sticky top-0 h-screen w-16 lg:w-60`, `bg-[var(--sidebar-bg)]`. **There is no
mobile drawer and no hamburger**: below `lg` the sidebar collapses to a 64px
icon rail that is always visible, items centre themselves
(`justify-center lg:justify-start`), and labels hide (`hidden lg:inline`).
Icons are lucide at `h-[18px] w-[18px]`, items `h-11`. Each item carries both
`title` and `aria-label` so the collapsed rail is still usable, and
`aria-current="page"` when active. Active state is a `bg-primary` pill drawn by
a framer-motion `layoutId` span behind the content — the icon and label need
`relative` to sit above it. Two nav groups separated by `gap-6`: the four
record sections, then Resources. Wordmark and "Student Center" lockup at the
top, `hidden lg:block` for the wide form.

### Top bar — in `AppShell`

`sticky top-0 z-30 h-14 shrink-0 border-b border-border bg-background/90 px-6
backdrop-blur lg:px-8`, contents right-aligned. It holds **only** the
`UserMenu`, and renders only when there is a session. No page title, no
breadcrumb, no search — those live in the page header.

### Page header — e.g. [ApplicantsClient.tsx:288](../src/components/applicants/ApplicantsClient.tsx#L288)

```tsx
<div className="flex flex-wrap items-end justify-between gap-4">
  <div>
    <h1 className="text-3xl font-bold">Applicants</h1>
    <p className="mt-0.5 text-sm text-muted-foreground">
      {filtered.length} of {applicants.length} applicants
    </p>
  </div>
  <div className="flex flex-wrap items-center justify-end gap-2">
    {/* secondary actions as variant="outline", primary last */}
    <Button asChild>
      <Link href="/applicants/new" className="flex items-center gap-1.5">
        <UserPlus className="h-4 w-4" /> New applicant
      </Link>
    </Button>
  </div>
</div>
```

`items-end` so the subtitle's baseline lines up with the buttons;
`flex-wrap` + `justify-end` so the action group drops below the title on a
narrow screen instead of squashing. The subtitle always states a count, and
when filters are on it says "N of M". The primary action is always the
rightmost.

Sub-pages (forms, detail, a folder) use the back-link header instead:
ghost `Button` with `ArrowLeft` and muted text, a vertical `Separator
className="h-4"`, then `h1` at `text-2xl`, with the save/edit action on the
right.

### Toolbar — [list-toolbar.tsx](../src/components/ui/list-toolbar.tsx)

`ListToolbar` is `flex flex-wrap items-center gap-3`. `ListSearch` is
`relative w-full max-w-sm` with a `Search` icon absolutely placed at
`left-3 top-1/2 -translate-y-1/2` and `pl-9` on the input. Filter `Select`s sit
beside it at fixed widths (`w-[150px]`, `w-[200px]`). The row wraps before the
search shrinks, so on a phone search takes the first line and the filters wrap
under it.

### Table — [table.tsx](../src/components/ui/table.tsx)

Flat, no outer border, no zebra. The wrapper is
`overflow-x-auto border-b border-border`; `TableHead` is `h-10 px-4
text-[13px] font-medium text-muted-foreground`; `TableCell` is `px-4 py-3`;
`TableRow` is `border-b border-border hover:bg-muted/40`.

Conventions the three lists all follow:

- First column `w-10` with the header checkbox; second `w-10` with a
  `tabular-nums text-xs text-muted-foreground` row number; last `w-10` with the
  `⋯` menu and `<span className="sr-only">Actions</span>` as its header.
- Rows are clickable (`group cursor-pointer hover:bg-muted`, `tabIndex={0}`,
  Enter/Space opens the detail sheet) and the handler bails out on
  `(event.target).closest("a,button")` so a link or menu inside never
  double-fires. The checkbox cell calls `stopPropagation`.
- Sortable headers are a `<button>` inside the `<th>`, with `aria-sort` on the
  `<th>` and a chevron that only renders on the active column.
- **Columns drop, they never shrink**: `hidden md:table-cell` for school,
  `hidden lg:table-cell` for the two assessment columns, `hidden
  xl:table-cell` for the date. Identity, score, status and the menu are the
  four that survive on a phone.
- Primary cell is a 32px `ApplicantAvatar` + name + one line of muted
  secondary text, `gap-2.5`, every text node `truncate` inside a `min-w-0`.

### Status badge

Two shapes, same colours. The `Badge` component
([badge.tsx](../src/components/ui/badge.tsx)) is
`rounded px-2 py-0.5 text-xs font-medium` with
default/secondary/destructive/outline/success/warning/info/purple variants. In
the lists the pill is written inline instead, straight off `getStatusConfig`:

```tsx
<span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${status.className}`}>
  {status.label}
</span>
```

Both are current. Prefer `Badge` for anything new; do not invent a sixth status
colour.

### Buttons — [button.tsx](../src/components/ui/button.tsx)

`cva`, base `inline-flex items-center justify-center gap-2 whitespace-nowrap
rounded-md text-sm font-medium transition-colors duration-150` with
`focus-visible:ring-2 ring-offset-2`, `disabled:opacity-50` and
`cursor-pointer`.

Variants: `default` (primary green, `hover:bg-primary/90`), `destructive`,
`outline` (`border-input bg-transparent hover:bg-muted`), `secondary`, `ghost`,
`link`. Sizes: `default` h-10 px-4, `sm` h-8 px-3 text-xs, `lg` h-10 px-6
text-base, `icon` h-9 w-9.

In practice: one `default` per header (the create action), `outline` for
everything beside it, `ghost` for back links and in-table icon buttons, and a
destructive *outline* — `variant="outline" className="text-destructive
hover:text-destructive"` — for dangerous actions in a header or bulk bar. Solid
`destructive` is reserved for the confirm button inside a dialog. Pass
`asChild` and wrap a `Link` rather than nesting a button in an anchor. Busy
state swaps the leading icon for `<Loader2 className="h-4 w-4 animate-spin" />`
and the label for a present participle with an ellipsis character — "Saving…",
"Deleting…", "Signing out…".

### Forms

`Card` has **no border, no background, no shadow** — it is
`bg-transparent shadow-none` and exists only to group. `CardHeader` is a
`border-b border-border pb-3 pt-2` rule, `CardTitle` an `<h2>` at
`text-lg font-bold`, `CardContent` `py-4 px-0`. So a form reads as titled
sections of one page, not a stack of panels.

Field recipe, repeated everywhere:

```tsx
<div className="space-y-1.5">
  <Label htmlFor="first-name">First name *</Label>
  <Input id="first-name" value={…} onChange={…} placeholder="Wanjiku" />
</div>
```

Two-up with `grid grid-cols-2 gap-4` (no breakpoint — these stay side by side
on a phone), required marked with a trailing `*` in the label, placeholders are
real Kenyan examples, never "e.g. …". `Input`/`Textarea`/`SelectTrigger` are
all `h-10 rounded-md border-input bg-card px-3 text-sm`; `Textarea` adds
`min-h-[80px] resize-none`. Errors are
`rounded-md bg-brick-soft px-4 py-2 text-sm text-destructive` above the form, or
a plain `text-sm text-destructive` line; successes get `role="status"`, errors
`role="alert"`. The photo picker is a 96px dashed-border button
(`border-2 border-dashed border-primary/30 hover:border-primary/60`) over
`bg-sky-soft` with a `Camera` icon and a hover scrim.

### Dialogs — [dialog.tsx](../src/components/ui/dialog.tsx), [bulk-delete-dialog.tsx](../src/components/ui/bulk-delete-dialog.tsx)

Radix. Overlay `bg-foreground/50` (tinted, not black). Content is centred,
`max-w-lg gap-4 rounded-lg bg-card p-6 shadow-xl`, with a fade + zoom-95 +
slide transition and an absolute close `X` at `right-4 top-4` carrying
`<span className="sr-only">Close</span>`.

A destructive confirmation: `DialogTitle` is
`flex items-center gap-2 text-destructive` with an `AlertTriangle h-5 w-5` and
**names the exact count** — "Delete 7 applicants?". The body says in plain
words what goes and what survives, and ends with
`<span className="font-medium text-foreground">This cannot be undone.</span>`.
Footer is right-aligned `gap-2`, Cancel as `outline` then the solid
`destructive` confirm, whose label repeats the count ("Delete 7 applicants").
The dialog refuses to close while `busy`. The worst action in the app
(clear all applicants) additionally makes someone type `DELETE ALL`, the
phrase living in [confirmations.ts](../src/lib/confirmations.ts).

### Sheets — [sheet.tsx](../src/components/ui/sheet.tsx)

Two variants over the same overlay. `SheetContent` is a centred modal
(`max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg bg-card
p-5 shadow-2xl sm:p-6`) used for the row quick-view. `SideSheetContent` is a
right-edge drawer (`inset-y-0 right-0 w-full max-w-xl`, slide-in-from-right),
used for Programme & scoring. Title at `text-2xl font-bold pr-8` — the padding
keeps it clear of the close button — with a `SheetDescription` under it wired
through `aria-describedby`.

### Dropdown / ⋯ menus — [dropdown-menu.tsx](../src/components/ui/dropdown-menu.tsx)

`min-w-[8rem] rounded-md border border-border bg-card p-1 shadow-md`, items
`rounded-sm px-2 py-1.5 text-sm focus:bg-muted cursor-pointer` with
`[&>svg]:size-4`, separator `-mx-1 my-1 h-px bg-border`.

The row trigger is `variant="ghost" size="icon"` at `h-8 w-8
text-muted-foreground` holding `MoreHorizontal`, with
`aria-label="More actions"`. Item order is View → Edit → separator → Delete,
the delete item `className="text-destructive"`. Every item pairs a lucide icon
with a one-word label. For a detail page with two or more record actions, use
[`ManageMenu`](../src/components/ui/manage-menu.tsx) — a primary "Manage"
button with a `ChevronDown` — and note its `modal={false}`: a modal Radix menu
can leave the body pointer-locked when an item opens a dialog in the same tick.
With one action, do not use a menu: ship a button that says what it does.

### Bulk action bar — [bulk-action-bar.tsx](../src/components/ui/bulk-action-bar.tsx)

Renders `null` at zero selected. `sticky bottom-4 z-20 flex flex-wrap
items-center gap-x-4 gap-y-3 rounded-md border border-border bg-card px-4 py-3
shadow-lg`, with `role="region"` and an `aria-label`. Count is `aria-live="polite"`,
then a ghost "Clear selection", then `ml-auto` for the actions — all
`size="sm"` with `h-3.5 w-3.5` icons. Delete is last and superadmin-only
(hidden in the UI *and* re-checked in
[bulk-actions.ts](../src/lib/bulk-actions.ts), because a server action is a
public endpoint).

### Toasts — [toast.tsx](../src/components/ui/toast.tsx)

`useToasts()` is per-page local state, not a context. Viewport is
`fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))]`,
`aria-live="polite"`, `pointer-events-none` with `pointer-events-auto` on each
toast. Three tones, each a soft brand tint with a matching border and lucide
icon: success `bg-leaf-soft` + `CheckCircle2`, error `bg-brick-soft` +
`AlertTriangle`, info `bg-sky-soft` + `Info`. Auto-dismiss at 7s. Every bulk
result, partial success included, goes here.

### Empty states

A filtered list empty renders one full-width cell:
`colSpan={n} className="py-12 text-center text-muted-foreground"` reading
"No scholars found." followed by a `text-primary underline` link to the create
page. A section with nothing in it yet gets one muted sentence that says what
to do next — "Every application has been reviewed.", "Nobody has been selected
yet. Open a reviewed applicant to select them." No illustrations, no empty-state
cards, no exclamation marks.

### Avatars and portraits

Three sizes of the same idea, all square with `object-top` so a crop never
takes the top of a head off:
[`ApplicantAvatar`](../src/components/ui/applicant-avatar.tsx) (`rounded-md
bg-sky-soft`, 32px in rows, 44px in dashboard lists, 112px on a detail hero,
initials fallback at 0.32× the box),
[`Portrait`](../src/components/ui/portrait.tsx) (fill, `bg-sky`, 600px
thumbnail, 6xl initials in `font-heading`), and
[`ProfileBand`](../src/components/ui/profile-band.tsx) (a 240px `Portrait` beside
a `text-3xl sm:text-4xl` name, status pill and detail list). The account avatar
in the top bar is the only `rounded-full` thing in the app.

All of these pass `unoptimized` to `next/image` on purpose: `/api/files` needs
the session cookie, which Next's image optimiser does not send, so the stored
WebP thumbnail (`photoVariantUrl`, `&w=128` / `&w=600`) *is* the optimisation.
Always pass an explicit `width`/`height` or `sizes` so a row keeps its height
before the photo lands, and `loading="eager"` only above the fold.

### Tabs — [tabs.tsx](../src/components/ui/tabs.tsx)

Underline, not pills: list is `flex w-full items-end gap-6 overflow-x-auto
border-b border-border`, trigger is `border-b-[3px] border-transparent px-0
pb-2.5 pt-1 text-[15px] font-medium` going
`data-[state=active]:border-primary data-[state=active]:text-foreground`. The
list scrolls sideways rather than wrapping on a narrow screen.

### Checkbox — [checkbox.tsx](../src/components/ui/checkbox.tsx)

A real `<input type="checkbox">` inside a 16px box, appearance stripped, with
`Check`/`Minus` lucide glyphs revealed by `peer-checked:` /
`peer-indeterminate:`. Native on purpose: it keeps the browser's keyboard
handling, label association and screen-reader semantics. `indeterminate` is a
DOM property, set in an effect. Selection logic lives in
[use-row-selection.ts](../src/lib/use-row-selection.ts), which narrows the
selection to the visible rows while rendering, so a bulk action can never touch
a filtered-out record; shift-click selects a range.

---

## 5. Mobile behaviour

There is no mobile-specific layout and no drawer. The whole adaptation is four
moves:

1. **Sidebar collapses to a 64px icon rail at `lg`** and stays on screen. No
   hamburger, no overlay nav.
2. **Padding steps up**, never down: `p-6 lg:p-8`, dashboard
   `px-5 sm:px-8 lg:px-10`.
3. **Table columns drop at `md` / `lg` / `xl`**; the table wrapper scrolls
   horizontally as a last resort.
4. **Header and toolbar rows `flex-wrap`** so action groups and filters stack
   rather than compress.

Breakpoints in use, by frequency: `lg` (padding, sidebar, two columns of
table), `md` (first columns to drop, login's two panes), `sm` (grid 1→2,
stacked→row, type bump), `xl` (date column, dashboard's two lists). Form grids
are the one thing that stay two-up at every width.

---

## 6. Accessibility conventions worth copying

- `aria-label` **and** `title` on every collapsed sidebar item;
  `aria-current="page"` on the active one.
- Icon-only buttons always carry an `aria-label`; decorative icons always
  `aria-hidden="true"`.
- Sortable `<th>` carries `aria-sort`; the actions column header is an
  `sr-only` "Actions".
- Live regions: `aria-live="polite"` on the toast viewport and the selection
  count; `role="status"` for notices, `role="alert"` for errors.
- Clickable rows are focusable and respond to Enter and Space, and never
  swallow a nested link or button.
- Focus ring is a different hue from the palette so it never reads as
  selection; it goes inset and dark on the photographic bands.
- `prefers-reduced-motion` is honoured globally and via
  `MotionConfig reducedMotion="user"`.

---

## 7. Appendix — what polishes this UI today

For anyone setting up a second repo to match.

**In this repo**

| Thing | What it does |
| --- | --- |
| [CLAUDE.md](../CLAUDE.md) | Project rules. Architecture, access control, section inventory, "Planned, not built", and the hard rules (never deploy security rules from here, never `NEXT_PUBLIC_` a secret). Mostly architectural — it says almost nothing about visual design, which is the gap this document and `.claude/skills/wahome-admin-ui/` fill. |
| [docs/integration-audit.md](integration-audit.md) | Route-by-route audit written before the merge into the website's `/admin` dashboard. The best existing map of what every page renders. |
| [README.md](../README.md) | Setup, commands, section table. No design content. |
| `.claude/skills/wahome-admin-ui/SKILL.md` | This system as an instruction set, with a match-Student-Center checklist. |
| `.claude/skills/ui-polish-process/SKILL.md` | The brand-neutral polishing workflow, reusable anywhere. |

**Installed in the account, not the repo** — these travel with the Claude
account, so they already apply in any repo on this machine, but a teammate
needs them installed separately:

| Thing | What it does |
| --- | --- |
| `frontend-design` skill (plugin `frontend-design` v1.1.1, Anthropic Directory) | Aesthetic direction for new UI: palettes, type, avoiding templated defaults. Opinionated about *inventing* a look; defer to this document when the job is matching one. |
| `dataviz` skill | Chart, dashboard and stat-tile design. Read before writing any chart code. Its placeholder palette must be swapped for the tokens in §1. |
| `duda-to-firebase-migration` plugin (My Uploads) | Site migration, SEO and mobile-fidelity workflow. Its mobile and screenshot-comparison habits are the ancestor of the before/after routine in `ui-polish-process`. |
| `claude-in-chrome` MCP server | Drives real Chrome. This is what makes the before/after screenshot routine possible, and the only way to see the app with a staff session attached. |
| `claude-vscode` MCP (`getDiagnostics`) | TypeScript errors without a terminal round-trip. |
| `claude-artifacts`, `Claude Docs`, `Canva`, `Constants` MCP servers | Publishing and asset tools. Not part of the UI loop. |

**Not configured, and worth knowing:** this repo has no `.claude/settings.json`,
no hooks, no project-level MCP config, no custom agents or slash commands, and
no `AGENTS.md`. `~/.claude/settings.json` sets only `{"model":
"claude-opus-5"}`. Nothing automatically enforces any of the above — these are
documents an agent must be pointed at.
