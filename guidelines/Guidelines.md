# Wahome Foundation Website: Project Guidelines

For anyone working in this repo, human or AI agent. Read this before starting a task.

## Working rules
- Never deploy, commit, or touch the production Firebase project (`wahome-foundation`) unless the owner explicitly asks.
- Do not change write paths, payment flows, or Firestore rules without being asked. Changes to payments or security rules need Akim's review.
- Test locally with the Firebase emulators (commands are in the README). The seed script refuses to run outside the emulator.
- Do not add dependencies without saying so first.
- Run the type-check and `pnpm build` before reporting done. If a check cannot run (build, browser, Excel), say so plainly and report the exact error. Never claim it passed.

## Structure and security
- Frontend: Vite + React + TypeScript in `src/app`. Backend: Firebase Functions in `functions/src`.
- Firestore rules deny all client access, except a signed-in user reading their own admin role document. All data access goes through Cloud Functions.
- Admins live in the `admins` collection (roles: staff, superadmin). Admin checks are enforced server-side, never only in the UI.
- Never commit `.env` files, keys, or secrets.

## Money and currency
- Never add up or convert currencies. Show USD and KES separately everywhere.
- Label Kenyan shillings KES, never KSh.
- Race prices come from ONE table: `functions/src/racePricing.ts` (Regular KES 500 / USD 4, VIP KES 1,000 / USD 8, VVIP KES 1,500 / USD 12). The server sets the amount from the registration's tier. Never trust an amount sent from the browser.
- `feeKes` is the tier list price. `feeUsd` is the amount actually captured by PayPal. M-Pesa payments are confirmed by an admin and the paid amount is not recorded, so label tier-price figures as "expected".
- Beneficiary-school students register free. They are never revenue.
- Donations are PayPal/USD. Verified ones are in `donations`; pending and failed attempts are in `donationAttempts`. Count each payment once.
- Records with `isTest === true` are excluded from reports and totals by default.
- Pending payments and unfulfilled pledges never count as money received.

## Dates and reports
- Report periods use Africa/Nairobi time. Month buckets use the Nairobi calendar month.
- Dates passed to the backend are plain `YYYY-MM-DD` strings. Dates shown in the UI use `Mmm,DD-YYYY` (e.g. Dec,02-2026).
- Month-only labels (chart axes, tables, "Largest month", "Busiest month") use `Mmm YYYY` (e.g. Dec 2026), with a space and no comma.
- Every report states which date it uses (payment date for money received, submission date for registration counts).
- Report numbers come from deterministic calculations in `getAdminReport`. Never from AI-generated figures.

## Admin dashboard design
- Montserrat. Foundation blue `#2C6E9E`, dark blue `#1F3A52`, gold `#DBA942` used sparingly, gray `#5B6670`.
- White content area, left sidebar navigation, thin dividers, 4-6px corner radius. No tinted alert panels and no pill badges. Semantic colors only for small status text or dots.
- Numbers use tabular figures and are right-aligned, with consistent money formatting.
- Every table is paginated using the shared component.
- Excel export (exceljs): one sheet per export, all filtered rows (not just the current page), real numbers and dates, and protection against formula injection.
- Plain-language copy. No developer terms (callable, collection names) in the UI.

## Privacy
- Do not show or export M-Pesa codes or personal data unless an admin needs it to verify a payment.

## Public site
- Public pages are customer-facing. Take extra care with `RegistrationForm.tsx` and `EventPage.tsx`, and keep the displayed KES prices in line with `racePricing.ts`.
