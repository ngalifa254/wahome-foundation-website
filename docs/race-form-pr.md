# Race registration form: compact layout and payment-step fixes

Follows on from #10, which is already merged and live. **UI only — no Cloud
Functions, Firestore rules, CI or pricing changes.** `git diff origin/main` is
three files: `src/app/EventPage.tsx`, `src/app/RegistrationForm.tsx` and
`src/styles/event.css`.

## What it does

**The whole form fits on a laptop screen.** The payment toggle and the Submit
button used to sit below the fold at 1366x768, so people could not see there
was a choice of payment method without scrolling, and the Submit button was
invisible when the dialog opened. The dialog is `max-height: min(90vh, 980px)`
with a 76px header, giving 615px of usable height at 768:

| | Bottom of Submit | 1366x768 | 1920x1080 |
| --- | --- | --- | --- |
| Before | 793px | cut off by 178px | visible |
| After | 575px | visible, 40px spare | visible, 321px spare |

Nothing was shrunk to get there. Input and label font sizes are unchanged and
the Turnstile widget still sits above Submit. The savings come from removing
the heading pill that just repeated the dialog's own "Participant
Registration" title, shortening the intro to one line, merging the two field
grids into one, and tightening label margins, input padding and section gaps.

**"Race registration type" is the same width as every other field.** One grid
now: three columns on desktop, two on tablet, one on phones. Row 1 is full
name, age and gender; row 2 category, registration type and email; row 3
phone. All seven fields measure 236px. Fewer rows is also part of why the form
got shorter.

**The payment step opens at the top.** Submitting happens at the foot of a
scrolling dialog, so the PayPal step used to open already scrolled past its
own heading and the amount due. It now scrolls back to the top.

**"I will pay later" is gone, and closing the dialog no longer loses the
registration.** Paying is the only button on the payment step. By that point
the registration is already saved and pending, so closing the dialog with the
X, Esc or a click outside now shows the participant what that means — their
reference, the amount in USD, the M-Pesa Paybill fallback with the KES amount
for their tier, and the note that staff will update the record once they
confirm it. Closing that notice closes the dialog and leaves the same notice
on the page, so the reference stays in front of them rather than vanishing
with the dialog.

That notice is now a single component used by both the dialog and the page, so
the two cannot drift apart. Most of the churn in `EventPage.tsx` is that
extraction — moved lines, not new behaviour.

## Not changed

- No Cloud Functions, Firestore rules, security rules or CI changes.
- No price changes: KES 500 / 1,000 / 1,500 and USD 5 / 10 / 15 as merged.
- `App.tsx` is untouched, so no other public page is affected.
- The donation modal is untouched.
- The M-Pesa path behaves exactly as before: submit closes the dialog and the
  page shows the Paybill steps in KES, with no USD anywhere.

## PayPal card-form country — looked at, deliberately not done

A default country for the guest card form was considered and dropped.
**PayPal documents no supported way to set it.** `buyer-country` is documented
as sandbox-only and must not be sent in live. `locale` sets the language and
region PayPal renders in and says nothing about the card form's country field.
The country codes on the Orders v2 call are stored on the order, not applied
to the hosted form.

What PayPal does support is a resolution order: the shipping address country
on the order, then the locale's country, then the logged-in user's country,
then the seller's country. As a Kenyan merchant we already land on KE at the
last step. The only lever would be attaching a shipping address to a race
entry that has nothing to ship, so this was left alone.

## Testing done

Automated, all passing:

- `tsc --noEmit`
- frontend lint (the CI config)
- `vite build --mode cloud`
- functions build, lint and the 72 unit tests — unchanged by this branch and
  rerun to confirm it

Checked in the browser against the emulators:

- Form geometry measured at both viewports; the numbers in the table above.
- All seven fields measure the same width.
- Payment step opens at `scrollTop 0` after submitting from the bottom of a
  scrolled dialog.
- Closing the payment step by **Esc**, by the **X** and by **clicking
  outside** each shows the unpaid notice with the reference, `USD 5.00`,
  Paybill 247247 / 208617, `KES 500` and the staff-update note.
- Closing that notice closes the dialog, and the page keeps the same notice
  with the reference and Paybill steps. Page scrolling is restored.
- Closing the dialog **before** registering still closes it outright — the
  safety net only engages once a registration exists.
- M-Pesa end to end: dialog closes on submit, page shows the KES Paybill
  steps, no USD anywhere.

Chrome would not size its window below 1552x832 on this machine, so the 768
screenshot was taken with the dialog pinned to 691px — exactly its `90vh`
height at a 768 viewport, which is the geometry that decides what fits. The
1080 case is measurement only.

## Reviewer

Akim.
