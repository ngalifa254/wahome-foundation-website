# Race registration: PayPal / card payment

## Context

Miles for Minds race registration is M-Pesa only. A participant submits the form,
gets a pending record, and pays by Paybill; an admin then confirms it by hand
against the M-Pesa statement. Overseas supporters have no way to pay, and every
paid registration costs an admin a manual reconciliation.

The donation modal already takes PayPal/card payments and auto-confirms them.
This brings the same capability to race registration: a "PayPal or card / M-Pesa"
toggle, server-set tier prices in USD, auto-confirmation on verified capture, and
an admin dashboard that reports KES and USD side by side without ever mixing them.

**The backend is already largely built.** `functions/src/racePricing.ts` and the
`startRacePayPalOrder` / `captureRacePayPalOrder` / `getRacePaymentStatus`
callables exist, complete with tier-priced orders, capture verification and
auto-confirmation. Only `captureRacePayPalOrder` is wired to anything (the admin
reconcile path); nothing on the public site calls the other two. So most of the
backend work is *connecting and extending* existing code, not writing it.

### Decisions (fixed)

- PayPal prices: Regular USD 5, VIP USD 10, VVIP USD 15. M-Pesa unchanged at
  KES 500 / 1,000 / 1,500.
- Registration modal gets the donation modal's toggle, **M-Pesa selected by default**.
- PayPal registrations auto-confirm on verified capture. M-Pesa stays pending.
- No sandbox. The live test is one real Regular (USD 5) registration, by a
  real participant, and it is **kept**: not refunded, not cancelled.
- Amounts stay in their own currency. Never convert, never add KES and USD.
- Beneficiary-school students (free, via school representative) are unchanged.
- Do not touch `src/app/App.tsx`. Do not change the checks in `isMatchingRaceCapture`.

### Settled during planning

- **Reports**: Summary tab only. `getAdminReport` keeps `reportType: "donations"`;
  no new report type.
- **Stale PayPal orders**: self-heal. When a saved `paypalOrderAmountUsd` no
  longer matches the tier price, discard it and create a fresh order.
- **Price lines**: update all four places on `/miles-for-minds`, not just the cards.
- **Abandoned checkouts**: stay pending; admins use the existing cancel action.

---

## Amendments

### Amendment 1 — admin M-Pesa confirmation backfills the money fields

When an admin confirms an M-Pesa payment (`confirmRaceRegistration`), also write
`paymentMethod: "mpesa"`, `currency: "KES"` and `amount` = the tier's KES price —
**unless `paymentStatus` is already `"verified"`**, which means PayPal got there
first and owns those fields.

This replaces the earlier "accept the edge case" note. It closes the case where a
registration started a PayPal checkout, was abandoned, and was then paid by
M-Pesa: the admin's confirmation now corrects `paymentMethod` from the stale
`paymentProvider: "paypal"` instead of leaving the record mislabelled.

### Amendment 2 — callable access (investigated, settled)

`lock-race-paypal-callables` holds one commit, `fe6a2bc` (10 Dec), and
**`git merge-base --is-ancestor fe6a2bc main` reports NO — it was never merged**.
`RACE_PAYPAL_CLOSED_MESSAGE` is absent from `main`, and
`functions/test/racePaypalAccess.test.cjs` does not exist there. The branch is
also ~10 commits behind main.

What `fe6a2bc` did:

- `startRacePayPalOrder` — order creation gutted, replaced by an unconditional
  `failed-precondition` throw closed to everyone, admins included.
- `captureRacePayPalOrder` — added `requirePaymentAdmin`, keeping it as a
  staff-only recovery tool for orders taken before PayPal was withdrawn.
- `getRacePaymentStatus` — same `requirePaymentAdmin` guard.
- Added 108 lines of access tests.
- Left `reconcileRacePayPalCapture` (already admin-gated) and `paypalWebhook`
  (signature-verified) untouched.

**So on `main` today all three are publicly callable** — v2 `onCall` with the
default public invoker and no in-handler auth check. No access change is needed
to let the public site call them; if anything they are more open than expected.
The branch is a record of a decision to withdraw race PayPal, which this work
reverses.

Agreed approach:

| Callable | Decision | Reason |
| --- | --- | --- |
| `startRacePayPalOrder` | stays public | Needed by `createOrder`. The server derives the amount from the stored tier and refuses non-paid tiers and already-verified registrations. |
| `captureRacePayPalOrder` | stays public | Needed by `onApprove`. `isMatchingRaceCapture` requires `COMPLETED`, USD, the exact expected amount, and a reference tying the capture to this registration. Unchanged. |
| `getRacePaymentStatus` | **`requirePaymentAdmin`** | The public flow never calls it — capture returns the status directly. Public, it lets anyone read payment status and receipt by registration id. Cherry-picked from `fe6a2bc`. |

Also: port `functions/test/racePaypalAccess.test.cjs`, rewritten for the new
reality — `getRacePaymentStatus` rejects an unauthenticated call; the two public
callables reject a bad registration id rather than being closed outright.

**No Turnstile on `startRacePayPalOrder`.** Considered and declined: PayPal's
idempotency key is `race-${registrationId}-${usd}`, so repeat calls for one
registration collapse into a single order, and an unpaid order is worthless. A
second Turnstile widget inside the same modal is poor UX and more moving parts in
the money path.

**The lock branch stays.** No deletion. The pull request description notes that it
exists, what it decided, and that this change supersedes it, so the history is
visible during review.

### Amendment 3 — release by pull request

No manual production deploy. Open a pull request from `paypal-inter` to `main`,
have **Akim** review it (the project guidelines already require his review for
payment changes), then merge. `main` auto-deploys hosting, functions and
Firestore rules through `.github/workflows/firebase-deploy.yml`.

---

## Step 0 — branch

Done: branched from an up-to-date `main` onto `paypal-inter`, clean tree. Never
commit to `main`. Stashes left alone.

---

## Phase 1 — Backend

### Files 1–3

**1. `functions/src/racePricing.ts`**

- USD to 5 / 10 / 15: `Regular: {kes: 500, usd: 5}`, `VIP: {kes: 1000, usd: 10}`,
  `VVIP: {kes: 1500, usd: 15}`.
- `LEGACY_RACE_ORDER_USD = "8.00"` stays. It does not collide with any new tier
  price, so the legacy-capture allowance remains valid.
- `verifyRacePayment` returns the payer email alongside `capture` and
  `paymentFields`.

**2. `functions/src/paypalClient.ts`**

- Add `payer?: {email_address?: string}` to `PayPalOrderResult`. PayPal's capture
  response carries it; the type does not model it today.

**3. `functions/src/index.ts`**

- `registerEvent` accepts and validates `paymentMethod` (`"mpesa"` | `"paypal"`,
  reject anything else) and writes `currency` and `amount` from the tier. It must
  never let the browser influence the amount.
- `startRacePayPalOrder`: where it currently throws *"This saved PayPal order has
  no matching package price"*, fall through and create a fresh order instead. The
  idempotency key already includes the price, so a changed price yields a new
  order with no duplicate.
- `captureRacePayPalOrder`: additionally write `paypalCaptureId`, `payerEmail`,
  `currency: "USD"` and `amount` (the captured USD).
- `confirmRaceRegistration`: amendment 1.
- `getRacePaymentStatus`: `requirePaymentAdmin` (amendment 2).
- `listEventRegistrations`: normalise legacy records in **one place**, so the
  table, the new filter, the Summary tab and the Excel export all agree:

  ```
  paymentMethod: data.paymentMethod ?? data.paymentProvider ?? "mpesa"
  currency:      data.currency ?? (method === "paypal" ? "USD" : "KES")
  amount:        data.amount ?? (currency === "USD" ? data.feeUsd : data.feeKes)
  ```

  Beneficiary-school records (fee 0) keep showing "Free" with no currency badge.

### Fields on a verified registration

`feeKes` / `feeUsd` keep their existing meaning per `guidelines/Guidelines.md`:
`feeKes` is the tier list price, `feeUsd` is what PayPal actually captured.
`currency` + `amount` are the record's money-of-record for display.

### Tests to update

`functions/test/racePricing.test.cjs` and `functions/test/raceLegacyOrders.test.cjs`
hardcode USD 4 / 8 / 12 and fail the moment the prices change. Both must be
updated. `npm --prefix functions test` runs `build && node --test`; CI does not
run it, so run it by hand.

---

## Phase 2 — Public site

### 4. `src/lib/racePricing.ts` (new)

Re-export `RACE_REGISTRATION_PRICING` from `../../functions/src/racePricing` and
add display helpers (`tierPriceLine(tier)` → `"KES 500 · USD 5"`, `tierUsd(tier)`).
The canonical table stays in `functions/src/`, as the guidelines require; it is
dependency-free, so Vite resolves it cleanly. UI code imports only this adapter,
so no component hardcodes a number.

This retires the duplicate table at `RegistrationForm.tsx:163`
(`const tierFees = { Regular: 500, … }`), which today silently shadows the server.

### 5. `src/app/RegistrationForm.tsx`

- Payment toggle, **M-Pesa default** (the donation modal defaults to PayPal —
  deliberately different here).
- Reuse `src/app/components/PayPalCheckoutButton.tsx` unchanged, so **`App.tsx` is
  never touched**. Copy the ~15 lines of toggle markup from `DonateModal`
  (`App.tsx:535-550`) rather than extracting a shared component: extracting means
  editing the file that holds every public page, and a small duplicate is the
  cheaper risk. Note the duplication in a comment.
- Dropdown shows both prices.
- Under PayPal, show the USD amount for the chosen tier.

### 6. `src/app/EventPage.tsx`

Price lines in three places, all reading from the adapter:

| Line | Today | Becomes |
| --- | --- | --- |
| `:257-259` tier cards | `"KES 500"` | `"KES 500 · USD 5"` |
| `:274` poster "Registration types" | `Regular KES 500 · VIP …` | same with USD |
| `:279` aside beside the form | `Regular: KES 500 — entry ticket.` | same with USD |

The confirmation at `:220-228` prints Paybill steps whenever `feeKes > 0`; it must
branch on method. PayPal shows **Payment confirmed**, the USD amount and the
capture id, with no Paybill steps.

### Flow, and what happens on cancel

1. Participant picks category, tier and method; fills the form.
2. Submit → `registerEvent` (with `paymentMethod`) → one pending record.
3. M-Pesa → existing Paybill confirmation. Unchanged.
4. PayPal → the button appears in the same modal, keyed to the `registrationId`:
   `createOrder` → `startRacePayPalOrder`, `onApprove` → `captureRacePayPalOrder`.

- **No record is confirmed without a verified capture.** `paymentStatus` becomes
  `"verified"` only inside `captureRacePayPalOrder`, after `isMatchingRaceCapture`
  checks status, currency, exact amount and reference.
- **No duplicate pending records.** The record is created once, by Submit.
  Re-opening PayPal reuses the same `registrationId`; `startRacePayPalOrder`
  returns the saved order when the price still matches, and
  `PayPalCheckoutButton` already de-duplicates concurrent `createOrder` calls via
  `createOrderInFlightRef`.
- An abandoned checkout leaves exactly one pending record, cancelled by an admin
  with the existing `cancelRaceRegistration`.

---

## Phase 3 — Admin dashboard

All in `src/app/EventRegistrationsDashboard.tsx`.

- **Fee column** — the record's own currency. Reuse the existing
  `formatCurrencyAmount(currency, amount)` already used by the donations table,
  replacing the hardcoded `` `KES ${formatKsh(item.feeKes)}.00` ``. Four sites: the
  desktop table (~1149), the mobile card foot (~1153), `describePackage` (~179),
  and the confirm-payment prompt (~379).
- **Payment column** — `M-Pesa` / `PayPal`, after Category/tier. Mirrors the
  donations table's Provider column.
- **Receipt** — already renders `paymentReceipt`, which for PayPal is the capture
  id. Title it so an admin knows what it is; fall back to `paypalCaptureId`.
- **Payment method filter** — beside Category, copying the
  `donationCurrencyFilter` control. Add to the pagination-reset deps (~924).
- **Summary tab** — counts only today. Add confirmed-fee totals **grouped by
  currency**, one row per currency, reusing the per-currency reduce from
  `donationTotals`. No combined total, no grand total across currencies.
- **Export Excel** — the registrations sheet (~961-976) already has `method` and
  `currency`, but `currency` is hardcoded `"KES"`. Fix it to the record's
  currency, keep `amount` as a real number (`kind: "number"`), and add
  `paypalOrderId` and `paypalCaptureId`. `src/lib/excelExport.ts` needs no change.

### Switch to M-Pesa

A participant who abandons PayPal checkout leaves a pending entry holding an
order it will never pay. `confirmRaceRegistration` refuses such a record on
purpose, because marking it paid while an uncaptured order exists could hide a
real payment — so without a way out, the entry is stuck.

New callable `switchRaceRegistrationToMpesa`, behind `requirePaymentAdmin`:

1. Fetches the order from PayPal. If it has any capture, or PayPal reports it
   `COMPLETED`, it refuses and points to the reconciliation tools.
2. If PayPal cannot be reached, or does not know the order, **nothing is
   changed**. Guessing "probably unpaid" from a failed lookup is the mistake the
   action exists to prevent.
3. Otherwise it clears `paypalOrderId` and `paypalOrderAmountUsd`, sets
   `paymentMethod: "mpesa"`, `currency: "KES"` and `amount` to the tier's KES
   price, and records `switchedToMpesaBy` and `switchedToMpesaAt`. The released
   order id is kept as `abandonedPaypalOrderId`, so the trail from a later
   PayPal query back to the registration survives.

After the switch, the ordinary Confirm payment action works.

In the dashboard the action appears only on a pending entry that still holds a
PayPal order, and asks for confirmation first. The participant's side of this
is the Paybill fallback shown on an unpaid PayPal confirmation.

**No Turnstile on `startRacePayPalOrder`.** Considered and declined: PayPal's
idempotency key is `race-${registrationId}-${usd}`, so repeat calls for one
registration collapse into a single order, and an unpaid order is worthless. A
second Turnstile widget inside the same modal is poor UX and more moving parts
in the money path.

---

## Verification

1. `npm --prefix functions run lint` and `npm --prefix functions run build`.
2. `npm --prefix functions test` (not run by CI).
3. `npx tsc --noEmit`, plus the frontend lint CI runs:
   `cd functions && ./node_modules/.bin/eslint --config .eslintrc.frontend.cjs ../src`
4. Emulators (`npm.cmd run emulators`, `npm.cmd run seed:emulator`,
   `npm.cmd run dev:emulator`): submit a Regular registration on each method.
   PayPal cannot complete against the emulator — confirm the record is created
   with `paymentMethod: "paypal"`, `currency: "USD"`, and stays pending. Confirm
   the M-Pesa path is unchanged, and that an admin confirmation backfills the
   fields per amendment 1.
5. Legacy records (no `paymentMethod`, no `currency`) read as M-Pesa / KES.
6. `git diff --stat main..paypal-inter -- src/` — expect `EventPage.tsx`,
   `RegistrationForm.tsx`, `EventRegistrationsDashboard.tsx`, `lib/racePricing.ts`
   and **nothing else under `src/app/`**. If `App.tsx` is listed, the toggle was
   extracted instead of copied; undo that.
7. Public pages on a preview channel, once approved: every `pagePaths` entry
   (`/`, `/about`, `/thomas-dk-wahome-scholarship`, `/wells-of-hope`,
   `/prize-giving`, `/mentorship`, `/miles-for-minds`), the donate modal, `/admin`
   → `/admin/registrations`, a free beneficiary-school registration, the legacy
   redirects, `robots.txt` and `sitemap.xml`.
   Build with `pnpm exec vite build --mode cloud` — **not `pnpm build`**, which has
   no `.env.production*` and ships without a Firebase key.
8. After merge and deploy: the live test, below.

---

## Live test plan

Run immediately after the merge deploys. Three things have never been proven
against real PayPal, because the emulator has no credentials: that a real order
id comes back, that a stale saved price produces a *new* order, and that Switch
to M-Pesa can tell a captured order from an abandoned one.

**Step 1 — a real registration.** Register a real participant, with their real
name and details, as **Regular**, paying by **PayPal or card**, **USD 5.00**.
This is a genuine entry in the race. It is not refunded, not cancelled, and not
marked as a test: it stands as that participant's registration.

**Step 2 — check the record.** In the dashboard the entry must read **Payment
confirmed**, Fee **USD 5.00**, Payment **PayPal**, and Receipt must be the
PayPal capture id. Cross-check that capture id, amount and currency in the
PayPal dashboard. They must match exactly.

**Step 3 — Switch to M-Pesa must refuse it.** Run the Switch to M-Pesa action
against this confirmed record. It must refuse, point to the reconciliation
tools, and leave the record untouched. This is the captured-order branch that
only unit tests cover today.

**Step 4 — a second, disposable registration.** Register again, choose PayPal,
then close the PayPal window without paying. The entry stays pending holding an
uncaptured order. Run Switch to M-Pesa: it must release the order, set the
record to M-Pesa and KES 500, and record `abandonedPaypalOrderId`. Then Confirm
payment must work, where before the switch it was refused. **Cancel this record
when the check is done** — it is a test entry, unlike step 1's.

**Step 5 — the export.** Export Excel and check the currency, amount, payment
method, and the PayPal order and capture id columns for both records.

**What is deliberately not done:** no refund. Step 1 is a real payment for a
real place in the race. Note that a refund would not write back to Firestore in
any case — `paypalWebhook` handles capture events only — so any future refund
has to be reflected by an admin using `unconfirmRaceRegistration`.

---

## Risks

1. **One live payment is the only real test.** No sandbox means the first genuine
   create → approve → capture → verify is with real money on the live site.
   Everything before it only proves the record is created correctly.
2. **The price change can strand in-flight orders.** The self-healing branch
   covers it, but it is new code on the path that takes money. Test it
   deliberately: set a registration's `paypalOrderAmountUsd` to 4 in the emulator
   and confirm a fresh order is created rather than an error thrown.
3. **`registerEvent` is a public, unauthenticated callable.** Adding a field
   widens the one endpoint anyone on the internet can call. Validate
   `paymentMethod` against the two literals; never let it influence the amount.
4. **Two race callables stay public by design.** `startRacePayPalOrder` and
   `captureRacePayPalOrder` must be, for the checkout to work. Their safety rests
   entirely on server-side tier pricing and the four checks in
   `isMatchingRaceCapture`. Do not loosen either.
5. **Auto-confirmation writes money state from a public endpoint.** Intended, and
   well guarded, but the highest-value code in the change.
6. **Refunds are invisible to the dashboard.** `paypalWebhook` handles capture
   events only, so a refunded registration still reads "Payment confirmed" until
   an admin unconfirms it. The live test makes no refund, but this applies to
   every refund the Foundation makes later.
7. **Currency mixing is a one-line mistake.** The Summary totals and the export
   are where a stray `reduce` could add USD to KES. Group by currency first, sum
   inside the group, never render a combined figure.
8. **`App.tsx` is 2,742 lines holding every public page.** Copying the toggle
   instead of extracting it is the whole reason the public diff stays small.
   Resist tidying this up in the same branch.
9. **One deploy ships everything.** Merging to `main` redeploys the public site,
   every function and the Firestore rules together. A broken functions build
   blocks the whole release.
10. **Beneficiary-school entries must stay free.** They share `registerEvent`, the
    Fee column, the Summary totals and the export. `getRaceTierPricing` returns
    null for their tier, which is what keeps them out of PayPal — check that holds
    after the currency changes.
11. **`lock-race-paypal-callables` contradicts `main` and this branch.** It is left
    in place and called out in the pull request so the decision it recorded is
    reviewed consciously rather than forgotten.
