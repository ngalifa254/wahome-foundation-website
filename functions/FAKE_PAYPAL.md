# Fake PayPal, for local testing

A stand-in for PayPal so the whole payment flow can be clicked through on
a laptop with no sandbox credentials. **It cannot run anywhere but a local
emulator.** See `src/fakePayPalGuard.ts` for the three conditions and
`test/fakePayPal.test.cjs` for the tests that hold them in place.

## What is and is not faked

Only the HTTP calls to PayPal. The fake is a `fetch` implementation
swapped in at one place, `resolveFetch` in `src/paypalClient.ts`, so
everything above it is the real code and is never bypassed:

| Faked | Real |
| --- | --- |
| `api-m.sandbox.paypal.com` requests | Order creation and its guards |
| PayPal's hosted checkout window | Capture, amount and currency verification |
| | Reconciliation search, webhook, confirmation transactions |
| | Every Firestore write, price and discount calculation |

## Turning it on

Two local, git-ignored files. Both are already set on this machine.

```
functions/.env.local        FAKE_PAYPAL=enabled
.env.development.local      VITE_FAKE_PAYPAL=enabled
```

Then restart the emulators and the dev server. The checkout shows a
hazard-striped **FAKE PAYPAL — TEST ONLY** panel in place of PayPal's
button.

## Turning it off, and using the real sandbox

Nothing needs to be removed. Delete or comment out those two lines, or
set them to anything other than `enabled`, and the real PayPal SDK and
the real API come back automatically.

When the sandbox values arrive:

1. Put `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` in
   `functions/.secret.local`.
2. Put `VITE_PAYPAL_CLIENT_ID` in `.env.development.local`.
3. Remove `FAKE_PAYPAL=enabled` and `VITE_FAKE_PAYPAL=enabled`.
4. Restart both. `PAYPAL_MODE=sandbox` is already set.

The fake refuses to run while `PAYPAL_MODE=live`, so the two can never
be confused.

## The five buttons

| Button | What the fake PayPal then does |
| --- | --- |
| **Pay** | Approves and captures the full amount. |
| **Cancel** | Closes without approving. Nothing is captured. |
| **Payment declined** | Refuses the capture. No money moves. |
| **Wrong amount** | Captures USD 5.00 less than we asked for. |
| **Pay but lose connection** | Captures in full, then the reply never arrives. |

The last two are the interesting ones. *Wrong amount* proves our
verification refuses a payment for a figure we did not ask for.
*Lose connection* leaves money taken at PayPal with our record still
pending — the case the admin reconciliation tools exist for.

## Running the scenarios

With the emulators up and seeded:

```
node functions/scripts/seed-emulator.cjs
node functions/scripts/fake-paypal-scenarios.cjs
```

It registers real groups and individuals, drives all eight scenarios
through the real callables, reads the resulting records back and prints
a pass/fail line per scenario.

## Clearing up

Fake orders are kept in a `fakePaypalOrders` collection in the emulator's
Firestore. It never exists anywhere else, and it goes when the emulator
data is reset.
