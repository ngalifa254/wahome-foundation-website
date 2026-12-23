---
name: ui-polish-process
description: A repeatable workflow for polishing an existing web UI — extract the design system already in the code, change one layer at a time, then verify with before/after screenshots, a keyboard pass and a narrow-viewport pass. Use when asked to tidy up, tighten, make consistent, modernise or "make it look better" on an app that already exists, or when auditing a UI for visual and accessibility inconsistencies. Brand-neutral: it carries no palette of its own.
---

# UI polish process

For improving a UI that already exists. The job is almost never "pick nicer
colours" — it is finding where the app contradicts itself and removing the
contradictions.

**This skill holds no colours, fonts or component styles.** It is the method.
Pair it with the project's own design-system skill or document; if there isn't
one, Phase 1 produces it.

Not for greenfield visual identity — use a design-direction skill for that.

## The rule that matters most

**Extract before you invent.** An existing app already has a design system,
whether or not anyone wrote it down. Polish means making the app obey the
system it already mostly follows, not imposing a new one. Every change should
be justifiable as "this is what the other 80% of the app already does".

When the code genuinely contradicts itself and there is no majority, that is a
decision for the user, not a default for you. Say what the two camps are, pick
the one with the better reasons, and flag it.

## Phase 0 — Scope and baseline

1. **Pin the scope.** Which screens, which states? Polish spreads without a
   boundary. Write the list down before touching anything.
2. **Clean tree, own branch.** `git status` first. Never mix a polish pass with
   a behaviour change — a reviewer must be able to assume nothing moved.
3. **Baseline the checks.** Run the project's lint and type check *before*
   changing anything, so you know which failures you inherited.
4. **Baseline the screens.** Capture before-shots now (see Phase 4). After the
   edits is too late.

## Phase 1 — Extract the system

Read, don't guess. Produce a short written inventory even if you throw it away.

| Layer | Where to look |
| --- | --- |
| Colour tokens | Global stylesheet, CSS custom properties, Tailwind/theme config. Record hex **and** the utility name |
| Type | Font loading (local, Google, system), the sizes actually used, and weights. Tally them |
| Spacing | Page frame, section rhythm, label→control gap, icon→label gap |
| Radius, shadow | Tally every distinct value. Note which are for overlays only |
| Motion | Transitions, animation libraries, reduced-motion handling |
| Components | The shared primitives folder, then how pages actually use them |
| Layout | Shell, nav, page header, toolbar, table, form, modal, menu, empty state |
| Breakpoints | Which ones are used and what each does |

Useful tallies — the counts tell you what is canonical and what is a one-off:

```bash
grep -rhoE 'shadow-[a-z0-9-]+' src --include=*.tsx | sort | uniq -c | sort -rn
grep -rhoE 'rounded(-[a-z0-9]+)?' src --include=*.tsx | sort | uniq -c | sort -rn
grep -rhoE 'text-(xs|sm|base|lg|xl|[2-6]xl|\[[0-9]+px\])' src --include=*.tsx | sort | uniq -c | sort -rn
grep -rhoE '\b(gap|space-y|space-x)-[0-9.]+' src --include=*.tsx | sort | uniq -c | sort -rn
grep -rhoE '#[0-9A-Fa-f]{6}' src --include=*.tsx | sort | uniq -c | sort -rn   # hard-coded colour = a finding
grep -rhoE '\b(sm|md|lg|xl|2xl):[a-z-]+' src --include=*.tsx | sort | uniq -c | sort -rn
```

Read the comments while you are in there. A comment explaining *why* a value is
odd ("this blue matches the photo backdrop", "unoptimized because the image
route needs a cookie") is a constraint, not a mistake. Breaking one of those is
the most expensive error available in a polish pass.

Then write the majority rule for each layer in one line each. That list is the
spec for Phase 3.

## Phase 2 — Audit against the system

Walk the scoped screens and list deviations. Record each as *file:line → what
it does → what the system says*. Do not fix anything yet; an audit you keep
interrupting misses the pattern that connects five findings.

What to look for, in the order that usually pays:

1. **Hard-coded values** where a token exists — a hex, a raw px, a one-off
   font size.
2. **Inconsistent elevation** — a shadow or border on something that elsewhere
   is flat, or vice versa.
3. **Inconsistent hierarchy** — the same rank of page titled two different
   sizes; two headings of different rank at the same size.
4. **Broken rhythm** — a section that uses different vertical spacing from its
   siblings.
5. **Action hierarchy** — more than one primary button in a header; a
   destructive action styled the same as a neutral one; the primary not in its
   usual position.
6. **Drifted copy** — Title Case next to sentence case, "Delete"/"Remove"/
   "Clear" for the same operation, placeholders reading "e.g. …" beside real
   examples, three dots instead of an ellipsis.
7. **Missing states** — no empty, loading, busy, error or partial-success
   state; a disabled control with no reason given.
8. **Accessibility gaps** — icon-only control with no accessible name;
   decorative icon not hidden; missing `aria-sort`, `aria-current`, live
   region; focus ring removed; a clickable row that is not focusable.
9. **Responsive failures** — content that squashes rather than reflowing or
   dropping; a header that overlaps itself; horizontal scroll on a phone.
10. **Dead or duplicated UI** — two components doing the same job, a variant
    nothing uses.

Sort findings into *inconsistency* (fix: conform to the majority),
*gap* (fix: add the missing state), and *question for the user* (a genuine
fork). Keep the third list short.

## Phase 3 — Change, one layer at a time

Work in passes, not screen by screen, and commit between passes. A
single-layer diff is reviewable; a mixed one is not.

Pass order, cheapest and safest first:

1. **Tokens** — replace hard-coded values with token classes. No visual change
   intended; any visual change here is a finding to report.
2. **Type** — bring sizes and weights onto the scale.
3. **Spacing** — page frame, section rhythm, control gaps.
4. **Elevation and shape** — radius and shadow onto their rules.
5. **Components** — replace bespoke markup with the shared primitive; extend
   the primitive rather than forking it.
6. **States** — add the missing empty, loading, busy, error and partial
   states.
7. **Accessibility** — names, roles, live regions, focus, keyboard paths.
8. **Copy** — casing, verbs, placeholders, punctuation.
9. **Responsive** — the narrow-width behaviour, last, because earlier passes
   move it.

Rules for every pass:

- **Reuse before you add.** A new component needs a reason the existing one
  cannot be extended.
- **Delete as you go.** A variant nothing uses, a stylesheet nothing imports.
- **Never change behaviour.** No data, routing, auth or permission logic in a
  polish branch. If you find a real bug, note it and leave it.
- **Respect the comments.** See Phase 1.
- **Stop at the scope line.** Note what you saw beyond it; do not drift.

## Phase 4 — Before/after screenshots

The point is a comparison, not a gallery. Same URL, same viewport, same scroll
position, same data, same signed-in state — only the code differs.

Routine:

1. Start the app the way the project actually runs it. Note any base path or
   prefix: mounting an app under a sub-path is common and the server root may
   404.
2. If it needs a session, drive a real browser with the real profile; sign in
   once before the before-shots. Use a tab you opened, never one the user is
   working in.
3. **Before**, on unmodified code: capture every scoped screen at a **desktop
   width (1440×900)** and a **phone width (390×844)**. Name them
   `<screen>-<width>-before.png` and keep them in the scratchpad.
4. Capture the states too, not just the happy page: empty list, filtered-to-
   nothing, loading, error, a menu open, a dialog open, something selected.
5. Make the change.
6. **After**: same screens, same widths, same scroll positions, same names with
   `-after`.
7. Compare pair by pair. Look for: elevation that appeared or vanished;
   alignment that shifted; a heading that changed size; a focus ring that
   disappeared; a column that squashed; text that now wraps or clips.
8. Where a pair *should* be identical — a token-only pass — say so explicitly.
   "No visual change, as intended" is a result worth reporting.

Never confirm a destructive dialog to screenshot its result. Capture the
dialog, close it.

## Phase 5 — Verify

Run all of these before reporting done.

- [ ] Lint clean, type check clean — and no worse than the Phase 0 baseline.
- [ ] Build succeeds.
- [ ] **Keyboard only**, on each scoped screen: everything reachable in a
      sensible order, focus always visible, Enter/Space work where a click
      does, Escape closes an overlay, focus returns to the trigger, no trap.
- [ ] **Narrow viewport** (390px): no horizontal scroll, nothing clipped or
      overlapping, tap targets still reachable, nav still usable.
- [ ] **Wide viewport**: content respects its max width rather than stretching
      into a single line of text 200 characters long.
- [ ] **Zoom to 200%**: layout reflows, nothing is lost.
- [ ] **Reduced motion** on: no animation plays that matters.
- [ ] **Contrast**: body text and muted text against their real backgrounds,
      and any text on a coloured pill, meet WCAG AA (4.5:1; 3:1 for text at
      ≥24px or bold ≥19px).
- [ ] Empty, loading, busy, error and partial-success states all render.
- [ ] `git diff` contains no behaviour change.
- [ ] Every finding from Phase 2 is fixed, deliberately deferred, or raised as
      a question.

## Phase 6 — Report

Lead with what changed and what did not. A useful report:

- One line per pass: what the pass did, how many places.
- The before/after pairs, side by side, with a sentence naming the difference.
- **Deliberately not changed**, with reasons — this is what stops the same
  suggestion coming back next week.
- Open questions, each with your recommendation.
- Anything out of scope you noticed, listed but untouched.

If the pass produced or refined a written design system, say where it lives, so
the next change starts from Phase 2 instead of Phase 1.

## Adapting this to a repo

First time in a new codebase, do three things:

1. Run Phase 1 and write the result to a document in the repo
   (`docs/design-system.md` is a good home).
2. Turn that document's rules into a project-specific skill, so the next agent
   reads tokens and recipes without re-deriving them.
3. Leave this skill brand-neutral. The moment a colour from one project lands
   in here, it stops being reusable.
