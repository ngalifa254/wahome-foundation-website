# RBAC audit — admin surface, guards, and proposed permission names

> **Phase 1 has since landed.** The guards described here have been replaced by
> named permissions; see [docs/rbac-permissions.md](rbac-permissions.md) for the
> catalogue, the roles and what is actually enforced. This document is kept as
> the snapshot the plan was drawn from, and is deliberately not updated.

Read-only audit of the admin surface as it stands at commit `dcc0366`. Nothing
in the code was changed. Its purpose is to be the input to role-based access
control planning: what exists, what guards it, and what each action should be
called once permissions are named rather than implied.

---

## 1. The one sentence summary

There is effectively **one permission today: "is an admin."**

Five differently named guard helpers, plus six hand-inlined copies of the same
check, all resolve to exactly the same test:

```
admins/{request.auth.uid} exists  AND  role ∈ {"staff", "superadmin"}
```

The only place the two roles diverge is granting and removing the `superadmin`
role itself. A `staff` account can read every registration, every donor email,
every sponsor enquiry, confirm money, cancel groups, delete records, export
everything to Excel, and add and remove other `staff` accounts.

---

## 2. The guards

All live in [functions/src/index.ts](../functions/src/index.ts) unless noted.

| Guard | Line | Test it performs | Returns | Failure message |
| --- | --- | --- | --- | --- |
| `requirePaymentAdmin` | [1102](../functions/src/index.ts#L1102) | admin doc exists, role ∈ {staff, superadmin} | `void` | "Only an administrator can configure PayPal verification." |
| `getAdminManagementContext` | [1121](../functions/src/index.ts#L1121) | same, then derives `canManageUsers` via `hasAdminUserManagementAccess` | `{role, canManageUsers}` | "This account is not an authorized administrator." |
| `requireRegistrationStaff` | [2645](../functions/src/index.ts#L2645) | same | caller `uid` | "Only event staff can change race registrations." |
| `requireDonationStaff` | [2721](../functions/src/index.ts#L2721) | same | caller `uid` | "Only event staff can change donations." |
| `requireEventSponsorAdmin` | [3104](../functions/src/index.ts#L3104) | same | caller `uid` | "Check that this signed-in account has a staff or superadmin record." |
| `isSupportedReportAdminRole` | [reports/donations.ts:463](../functions/src/reports/donations.ts#L463) | pure predicate: `role === "staff" \|\| role === "superadmin"` | `boolean` | (caller raises "Only staff or superadmins can view reports.") |
| `verifyAdminRole` | [src/lib/adminAuth.ts:34](../src/lib/adminAuth.ts#L34) | **client only** — reads own `admins/{uid}`, returns `admin` / `not-admin` / `unavailable` | `AdminRoleResult` | gate in `App.tsx` signs the user out |

Six callables skip the helpers and inline the identical check:
`reconcileDonationPayPalCapture` ([861](../functions/src/index.ts#L861)),
`confirmRaceRegistration` ([2187](../functions/src/index.ts#L2187)),
`listEventRegistrations` ([2825](../functions/src/index.ts#L2825)),
`listGeneralDonations` ([2985](../functions/src/index.ts#L2985)),
`listDonationAttempts` ([3031](../functions/src/index.ts#L3031)),
`getAdminReport` ([3550](../functions/src/index.ts#L3550)).

### Superadmin-only logic

Three pure functions in
[functions/src/adminUserAccess.ts](../functions/src/adminUserAccess.ts) hold the
only real role distinction in the system:

- `hasAdminUserManagementAccess` — both roles may manage the team.
- `canGrantAdminRole` — only a superadmin may grant `superadmin`.
- `adminRemovalBlocker` — nobody removes themselves; only a superadmin removes a
  superadmin; the last superadmin can never be removed.

### Two notes worth carrying into the design

1. **`verifyAdminRole` coerces unknown roles to `staff`**
   ([adminAuth.ts:44](../src/lib/adminAuth.ts#L44)): `data.role === "superadmin"
   ? "superadmin" : "staff"`. An `admins/{uid}` document with `role: "viewer"`,
   or with no `role` at all, passes the client gate and renders the whole
   dashboard shell. Every server call then fails `permission-denied`, so no data
   leaks — but the moment a third role is introduced, this line hands it full
   `staff` UI. It is the first thing to change.
2. **`invoker: "public"`** is set on `getAdminUserManagementAccess`,
   `getAdminUserManagementAccessV2`, `listAdminUsers`, `createAdminUser` and
   `removeAdminUser`. That is transport-level only (it lets unauthenticated IAM
   reach the function); authorization stays in the handler. Intentional, but it
   means these five have no second line of defence if a handler check is ever
   dropped.

---

## 3. Admin Cloud Functions and callables

Every row is `onCall` unless marked. "Guard" names what actually runs.

### 3.1 Registrations and groups

| Callable | Line | Reads / changes | Guard | Proposed permission |
| --- | --- | --- | --- | --- |
| `listEventRegistrations` | [2819](../functions/src/index.ts#L2819) | Reads all of `eventRegistrations` for the event, unlimited. Returns participant names, ages, gender, **email, phone**, school representative name/email/phone, fees, payment status, PayPal order and capture ids, M-Pesa codes | inline role check | `registrations.view` |
| `listRaceGroups` | [2943](../functions/src/index.ts#L2943) | Reads all of `raceGroups` for the event. Returns group name, **contact name/email/phone**, head count, subtotal/discount/total, payment status, M-Pesa code, PayPal ids, reconciliation flags | `requireRegistrationStaff` | `registrations.groups.view` |
| `confirmRaceRegistration` | [2185](../functions/src/index.ts#L2185) | Writes `paymentStatus: verified`, `paymentMethod`, `currency`, `amount`, `paidAt`, `adminConfirmedBy/At` on one registration. Refuses group members and registrations holding a PayPal order | inline role check | `payments.confirm` |
| `unconfirmRaceRegistration` | [2673](../functions/src/index.ts#L2673) | Reverses the above: back to `pending`, stamps `unconfirmedBy/At`. Only for `admin_confirmed` / `school_sponsored` | `requireRegistrationStaff` | `payments.unconfirm` |
| `cancelRaceRegistration` | [2695](../functions/src/index.ts#L2695) | Writes `registrationStatus: cancelled`, `cancelledBy/At`. Keeps the record and payment history. Refuses group members | `requireRegistrationStaff` | `registrations.cancel` |
| `confirmRaceGroup` | [2253](../functions/src/index.ts#L2253) | Transaction: verifies the group **and every active member** together, consumes the M-Pesa code into `raceGroupMpesaCodes` so one payment cannot confirm two groups | `requireRegistrationStaff` | `payments.confirm` (group scope) |
| `previewRaceGroupWithdrawal` | [2359](../functions/src/index.ts#L2359) | Read-only: computes the new total and a fingerprint. Returns group reference, payment method, whether a PayPal order is open | `requireRegistrationStaff` | `registrations.groups.edit` |
| `withdrawRaceGroupMember` | [2404](../functions/src/index.ts#L2404) | Marks a member `withdrawn`, re-prices a pending group, releases an open PayPal order (asks PayPal first whether it took money). Fingerprint-checked inside the transaction | `requireRegistrationStaff` | `registrations.groups.edit` |
| `cancelRaceGroup` | [2576](../functions/src/index.ts#L2576) | Cancels the whole group, releases an open PayPal order, keeps money already received | `requireRegistrationStaff` | `registrations.groups.cancel` |

### 3.2 Payments and PayPal reconciliation

| Callable | Line | Reads / changes | Guard | Proposed permission |
| --- | --- | --- | --- | --- |
| `getRacePaymentStatus` | [2011](../functions/src/index.ts#L2011) | Returns `paymentStatus` and receipt for a registration or group. Deliberately no contact details | `requirePaymentAdmin` | `payments.status.view` |
| `switchRaceRegistrationToMpesa` | [2058](../functions/src/index.ts#L2058) | Asks PayPal whether an abandoned order took money; if not, moves the record to `abandonedPaypalOrderId` and re-prices in KES. Refuses to guess on a failed lookup | `requirePaymentAdmin` | `payments.rail.switch` |
| `reconcileRacePayPalCapture` | [944](../functions/src/index.ts#L944) | Looks up a PayPal capture by id or order, verifies amount + currency, then confirms the registration or group. A mismatch writes the `paymentReconciliation*` flags instead | `requirePaymentAdmin` | `payments.paypal.reconcile` |
| `reconcileDonationPayPalCapture` | [854](../functions/src/index.ts#L854) | Same for a donation or legacy donation attempt; finalizes the record on a verified match | inline role check | `payments.paypal.reconcile` |
| `ensurePayPalWebhook` | [1308](../functions/src/index.ts#L1308) | Registers the signed PayPal webhook against the live REST app, writes `system/paypalWebhook`. **Fired automatically on every dashboard mount** ([dashboard:875](../src/app/EventRegistrationsDashboard.tsx#L875)) | `requirePaymentAdmin` | `payments.paypal.configure` |
| `captureRacePayPalOrder` | [1827](../functions/src/index.ts#L1827) | **No auth guard — public by design** (the payer's browser captures). The dashboard also calls it from the registration row's PayPal recovery path ([dashboard:826](../src/app/EventRegistrationsDashboard.tsx#L826)) | none; guarded by `checkOrderUsable` on the stored order | n/a — not an admin action, but see §6 |
| `paypalWebhook` (`onRequest`) | [1341](../functions/src/index.ts#L1341) | Signature-verified PayPal callback; confirms payments without any human | signature verification | n/a |

### 3.3 Donations

| Callable | Line | Reads / changes | Guard | Proposed permission |
| --- | --- | --- | --- | --- |
| `listGeneralDonations` | [2980](../functions/src/index.ts#L2980) | Reads up to 1000 `donations`, returns 500. **Donor name and email**, amount, currency, provider, receipt, test flag. `includeTestRecords` toggles test rows | inline role check | `donations.view` |
| `listDonationAttempts` | [3027](../functions/src/index.ts#L3027) | Legacy. Pending and failed rows from `donationAttempts` + `donations`, with donor name and email | inline role check | `donations.attempts.view` |
| `confirmGeneralDonation` | [2752](../functions/src/index.ts#L2752) | `paymentStatus: verified`, `paymentMethod: admin_confirmed`, `adminConfirmedBy/At`. Non-PayPal only | `requireDonationStaff` | `donations.confirm` |
| `unconfirmGeneralDonation` | [2766](../functions/src/index.ts#L2766) | Back to `pending`, stamps `unconfirmedBy/At`. Only for `admin_confirmed` | `requireDonationStaff` | `donations.unconfirm` |
| `hideGeneralDonation` | [2800](../functions/src/index.ts#L2800) | Soft delete: `adminHidden`, `adminHiddenBy/At`. Row leaves the list; reports are untouched. Allowed for PayPal donations too | `requireDonationStaff` | `donations.hide` |

### 3.4 Sponsors and sponsor enquiries

| Callable | Line | Reads / changes | Guard | Proposed permission |
| --- | --- | --- | --- | --- |
| `listEventSponsors` | [3118](../functions/src/index.ts#L3118) | Reads `eventSponsors`. **Also writes**: a transaction seeds three starter sponsors and `dashboardSettings/eventSponsors` on first call | `requireEventSponsorAdmin` | `sponsors.view` |
| `saveEventSponsor` | [3158](../functions/src/index.ts#L3158) | Creates or updates a sponsor: organization, contact person, email, amount (KES), Confirmed/Pledged status, logo flag, in-kind note | `requireEventSponsorAdmin` | `sponsors.edit` |
| `deleteEventSponsor` | [3214](../functions/src/index.ts#L3214) | **Hard delete** of one `eventSponsors` document | `requireEventSponsorAdmin` | `sponsors.delete` |
| `listSponsorInquiries` | [3362](../functions/src/index.ts#L3362) | Up to 500 `eventSponsorshipInquiries`. **Contact name, email, phone**, support message, package, pledged USD, recurrence, billing organization and email, status | `requireEventSponsorAdmin` | `sponsors.enquiries.view` |
| `updateSponsorInquiry` | [3441](../functions/src/index.ts#L3441) | Rewrites contact and billing fields, status, and may move the enquiry to another package — the amount is read from the shared package list, never from the request. Stamps `packageChangedBy/At`, `updatedBy/At` | `requireEventSponsorAdmin` | `sponsors.enquiries.edit` |
| `deleteSponsorInquiry` | [3540](../functions/src/index.ts#L3540) | **Hard delete**. The only way to clear spam that passes Turnstile | `requireEventSponsorAdmin` | `sponsors.enquiries.delete` |
| `submitSponsorInquiry` | [3227](../functions/src/index.ts#L3227) | Public form, Turnstile-protected. Listed for completeness | none (Turnstile) | n/a |

### 3.5 Reports

| Callable | Line | Reads / changes | Guard | Proposed permission |
| --- | --- | --- | --- | --- |
| `getAdminReport` | [3548](../functions/src/index.ts#L3548) | Donations report for an inclusive Nairobi date range. Queries `donations` by `paidAt` and `createdAt`, `donationAttempts` by `createdAt`, plus a paged scan of verified records missing `paidAt`. Returns aggregates | inline check via `isSupportedReportAdminRole` | `reports.donations.view` |

### 3.6 Admin user management

| Callable | Line | Reads / changes | Guard | Proposed permission |
| --- | --- | --- | --- | --- |
| `getAdminUserManagementAccess` | [1136](../functions/src/index.ts#L1136) | Returns `canManageUsers`, `canCreateSuperadmin`. Superseded | `getAdminManagementContext` | `admins.self.view` |
| `getAdminUserManagementAccessV2` | [1145](../functions/src/index.ts#L1145) | The same plus `role`. What the dashboard calls on mount | `getAdminManagementContext` | `admins.self.view` |
| `listAdminUsers` | [1182](../functions/src/index.ts#L1182) | Reads up to 200 `admins` documents **and their Firebase Auth records** in batches of 100 (`getAdminAuthDetails`, [1163](../functions/src/index.ts#L1163)) for email and display name | `getAdminManagementContext` + `canManageUsers` | `admins.view` |
| `createAdminUser` | [1196](../functions/src/index.ts#L1196) | **Creates a Firebase Auth user** and the matching `admins/{uid}` document in one go, rolling the Auth user back if the Firestore write fails. Role defaults to `staff` | `getAdminManagementContext` + `canManageUsers` + `canGrantAdminRole` | `admins.create` / `admins.create.superadmin` |
| `removeAdminUser` | [1259](../functions/src/index.ts#L1259) | Transaction deletes `admins/{uid}`, counts superadmins, applies `adminRemovalBlocker`, then **deletes the Firebase Auth account**. Access ends immediately because every guard re-reads the document | `getAdminManagementContext` + `adminRemovalBlocker` | `admins.remove` / `admins.remove.superadmin` |

---

## 4. Admin views, buttons and exports

The dashboard is one component,
[EventRegistrationsDashboard.tsx](../src/app/EventRegistrationsDashboard.tsx).
`activeView` switches between six views
([line 327](../src/app/EventRegistrationsDashboard.tsx#L327)); five are in the
sidebar `NAV_ITEMS` ([335](../src/app/EventRegistrationsDashboard.tsx#L335)) and
Settings is reached from the account menu.

**No view is role-gated.** Every nav item renders for every admin. The only
role-conditional UI in the entire dashboard is inside Settings.

### 4.1 Views

| View | Loads via | Data on screen | Gate today | Proposed permission |
| --- | --- | --- | --- | --- |
| Registrations → Participants | `listEventRegistrations` + `listRaceGroups` | Name, email, phone, age, gender, category, tier, fee, receipt, status | none beyond admin | `registrations.view` |
| Registrations → Groups ([1543](../src/app/EventRegistrationsDashboard.tsx#L1543)) | `listRaceGroups` | Group totals, contact email, price breakdown, M-Pesa code, member list, reconciliation warnings | none | `registrations.groups.view` |
| Money tiles ([1511](../src/app/EventRegistrationsDashboard.tsx#L1511)) | summed client-side over every registration returned | Money received / expected per currency | none | `registrations.totals.view` |
| General donations | `listGeneralDonations` | Donor name, email, amount, provider, receipt, status | none | `donations.view` |
| Sponsors | `listEventSponsors` | Organization, contact, email, KES amount, status, in-kind | none | `sponsors.view` |
| Sponsor enquiries | `listSponsorInquiries` | Contact, organization, email, phone, package, pledge, invoice and billing details, message | none | `sponsors.enquiries.view` |
| Reports ([AdminReportsPage.tsx](../src/app/AdminReportsPage.tsx)) | `getAdminReport` | Donation aggregates for a date range | none | `reports.donations.view` |
| Settings | `getAdminUserManagementAccessV2` + `listAdminUsers` | Own name/email/role; the team table | team section hidden unless `canManageUsers` ([2003](../src/app/EventRegistrationsDashboard.tsx#L2003)) | `admins.view` |

### 4.2 Buttons and row actions

| Control | Where | Calls | Gate today | Proposed permission |
| --- | --- | --- | --- | --- |
| Registration ⋯ → View details | [1676](../src/app/EventRegistrationsDashboard.tsx#L1676) | nothing (local dialog) | none | `registrations.view` |
| Registration ⋯ → Verify payment | `verifyFromMenu` [653](../src/app/EventRegistrationsDashboard.tsx#L653) | `confirmRaceRegistration` | pending + not grouped | `payments.confirm` |
| Registration ⋯ → Mark unpaid | `markRegistrationUnpaid` [506](../src/app/EventRegistrationsDashboard.tsx#L506) | `unconfirmRaceRegistration` | verified + admin/school confirmed | `payments.unconfirm` |
| Registration ⋯ → Switch to M-Pesa | `switchRegistrationToMpesa` [669](../src/app/EventRegistrationsDashboard.tsx#L669) | `switchRaceRegistrationToMpesa` | pending + has PayPal order | `payments.rail.switch` |
| Registration ⋯ → Cancel registration | `cancelRegistration` [525](../src/app/EventRegistrationsDashboard.tsx#L525) | `cancelRaceRegistration` | not grouped, not cancelled | `registrations.cancel` |
| Registration ⋯ → Withdraw from group | `withdrawMember` [1372](../src/app/EventRegistrationsDashboard.tsx#L1372) | `previewRaceGroupWithdrawal` then `withdrawRaceGroupMember` | grouped, active | `registrations.groups.edit` |
| Group row → Confirm payment | `openGroupConfirm` [1289](../src/app/EventRegistrationsDashboard.tsx#L1289) | `confirmRaceGroup` | `canConfirmGroupByHand` | `payments.confirm` |
| Group row → Verify PayPal | `reconcileGroupPayPal` [799](../src/app/EventRegistrationsDashboard.tsx#L799) | `reconcileRacePayPalCapture` | pending PayPal group with an order | `payments.paypal.reconcile` |
| Group detail → Withdraw ⟨name⟩ | [1652](../src/app/EventRegistrationsDashboard.tsx#L1652) | as Withdraw above | >1 live member | `registrations.groups.edit` |
| Group detail → Cancel whole group | `cancelGroup` [1341](../src/app/EventRegistrationsDashboard.tsx#L1341) | `cancelRaceGroup` | not cancelled | `registrations.groups.cancel` |
| PayPal recovery → capture by order | `reconcilePayPalPayment` [816](../src/app/EventRegistrationsDashboard.tsx#L816) | `captureRacePayPalOrder` | none | `payments.paypal.reconcile` |
| PayPal recovery → by capture id / auto | `reconcileByCaptureId` [838](../src/app/EventRegistrationsDashboard.tsx#L838) | `reconcileRacePayPalCapture` | none | `payments.paypal.reconcile` |
| Donation ⋯ → Verify payment | `changeDonationStatus` [547](../src/app/EventRegistrationsDashboard.tsx#L547) | `confirmGeneralDonation` | non-PayPal, unverified | `donations.confirm` |
| Donation ⋯ → Mark unpaid | same | `unconfirmGeneralDonation` | non-PayPal, `admin_confirmed` | `donations.unconfirm` |
| Donation ⋯ → Remove from list | `hideDonation` [567](../src/app/EventRegistrationsDashboard.tsx#L567) | `hideGeneralDonation` | none | `donations.hide` |
| Donations → Show test records | [2043](../src/app/EventRegistrationsDashboard.tsx#L2043) | `listGeneralDonations({includeTestRecords})` | none | `donations.test.view` |
| Sponsors → Add sponsor | `openSponsorEditor` [1149](../src/app/EventRegistrationsDashboard.tsx#L1149) → `saveSponsor` [1172](../src/app/EventRegistrationsDashboard.tsx#L1172) | `saveEventSponsor` | none | `sponsors.edit` |
| Sponsor ⋯ → View/Edit | same | `saveEventSponsor` | none | `sponsors.edit` |
| Sponsor ⋯ → Verify | `verifySponsor` [1205](../src/app/EventRegistrationsDashboard.tsx#L1205) | `saveEventSponsor` with `status: Confirmed` | status is Pledged | `sponsors.confirm` |
| Sponsor ⋯ → Delete | `deleteSponsor` [1241](../src/app/EventRegistrationsDashboard.tsx#L1241) | `deleteEventSponsor` | none | `sponsors.delete` |
| Enquiry ⋯ → Edit | `openInquiryEditor` [587](../src/app/EventRegistrationsDashboard.tsx#L587) → `saveInquiry` [606](../src/app/EventRegistrationsDashboard.tsx#L606) | `updateSponsorInquiry` | none | `sponsors.enquiries.edit` |
| Enquiry ⋯ → Delete | `deleteInquiry` [631](../src/app/EventRegistrationsDashboard.tsx#L631) | `deleteSponsorInquiry` | none | `sponsors.enquiries.delete` |
| Settings → New user | `handleCreateAdminUser` [1009](../src/app/EventRegistrationsDashboard.tsx#L1009) | `createAdminUser` | **`canManageUsers`** | `admins.create` |
| Settings → Role select, Superadmin option | [2005](../src/app/EventRegistrationsDashboard.tsx#L2005) | — | **`canCreateSuperadmin`** | `admins.create.superadmin` |
| Settings → Remove (per member) | `canRemoveMember` [1146](../src/app/EventRegistrationsDashboard.tsx#L1146) → `handleRemoveMember` [1123](../src/app/EventRegistrationsDashboard.tsx#L1123) | `removeAdminUser` | **`canManageUsers`, not self, and superadmin targets need `accountRole === "superadmin"`** | `admins.remove` / `admins.remove.superadmin` |
| Refresh (every view) | `refreshCurrentView` [1856](../src/app/EventRegistrationsDashboard.tsx#L1856) | the view's list callable | none | the view's `*.view` |

### 4.3 Exports

`handleExportExcel` ([1701](../src/app/EventRegistrationsDashboard.tsx#L1701))
builds four workbooks with
[src/lib/excelExport.ts](../src/lib/excelExport.ts). **Every export is pure
client-side work over data already fetched** — no server call, no separate
guard. Anyone who can see a view can export it, byte for byte.

| Export button | Workbook | Columns worth noting | Proposed permission |
| --- | --- | --- | --- |
| Registrations → Export Excel | `wahome-race-register-<date>.xlsx` | Name, **email**, age, gender, category, tier, fee, currency, beneficiary school, school representative, payment method, group name/reference/discount, PayPal order and capture, receipt, status, registered at | `registrations.export` |
| Sponsors → Export Excel | `wahome-sponsors-<date>.xlsx` | Organization, contact person, **email**, amount, status, logo submitted | `sponsors.export` |
| Sponsor enquiries → Export Excel | `wahome-sponsor-enquiries-<date>.xlsx` | Contact, organization, **email, phone**, package, pledged amount, commitment, invoice requested, **billing organization and email**, support message, status | `sponsors.enquiries.export` |
| General donations → Export Excel | `wahome-donations-<date>.xlsx` | **Donor name, email**, amount, currency, provider, receipt, reference, status, created at | `donations.export` |

Separating export from view therefore needs a server change: the list callables
would have to stop returning the personal columns, or the export would have to
move behind its own callable. As it stands `*.export` can only ever be a UI
hint.

---

## 5. The `admins/{uid}` document

### Shape

Document id is the Firebase Auth UID. Only `role` is load-bearing.

| Field | Type | Written by | Read by | Notes |
| --- | --- | --- | --- | --- |
| `role` | `"staff" \| "superadmin"` | `createAdminUser` | **every guard**, `verifyAdminRole`, `toAdminTeamRow` | The whole access model. A document whose role is neither value is treated as not an admin by `toAdminTeamRow` and by every server guard |
| `email` | string | `createAdminUser` | `toAdminTeamRow`, `removeAdminUser` (return value) | A copy. Firebase Auth is the source of truth; `getAdminAuthDetails` fills it in when absent |
| `displayName` | string | `createAdminUser` | `toAdminTeamRow` | Same; falls back to Auth, then to the email |
| `createdBy` | string (UID) | `createAdminUser` | nothing reads it | Audit only |
| `createdAt` | server timestamp | `createAdminUser` | nothing reads it | Audit only |

A document created by hand in the Firebase console typically holds only `role`,
which is why `getAdminAuthDetails` exists. **There is no `update` path** — no
callable or script edits an existing admin document, so a role change today
means editing Firestore directly, and there is no stored audit of it.

### Every read and write

**Writes**

| Site | Operation |
| --- | --- |
| `createAdminUser` [1223](../functions/src/index.ts#L1223) | `.create()` — email, displayName, role, createdBy, createdAt |
| `removeAdminUser` [1268–1288](../functions/src/index.ts#L1268) | transactional `.delete()` after `adminRemovalBlocker` |
| [functions/scripts/seed-emulator.cjs:49–52](../functions/scripts/seed-emulator.cjs#L49) | emulator seed: writes a superadmin and a staff doc, deletes a viewer doc |
| Firebase console / `README.md` [51](../README.md#L51) | documented manual path for the first admin |

No client write path exists. `firestore.rules` [9](../firestore.rules#L9) sets
`allow write: if false` on `admins/{uid}`.

**Reads**

| Site | Which document |
| --- | --- |
| `reconcileDonationPayPalCapture` [861](../functions/src/index.ts#L861) | caller's |
| `requirePaymentAdmin` [1104](../functions/src/index.ts#L1104) | caller's |
| `getAdminManagementContext` [1123](../functions/src/index.ts#L1123) | caller's |
| `listAdminUsers` [1187](../functions/src/index.ts#L1187) | **the whole collection**, `limit(200)` |
| `removeAdminUser` [1274](../functions/src/index.ts#L1274) | target's, plus `where("role","==","superadmin").limit(2)` inside the transaction |
| `confirmRaceRegistration` [2187](../functions/src/index.ts#L2187) | caller's |
| `requireRegistrationStaff` [2647](../functions/src/index.ts#L2647) | caller's |
| `requireDonationStaff` [2723](../functions/src/index.ts#L2723) | caller's |
| `listEventRegistrations` [2825](../functions/src/index.ts#L2825) | caller's |
| `listGeneralDonations` [2985](../functions/src/index.ts#L2985) | caller's |
| `listDonationAttempts` [3031](../functions/src/index.ts#L3031) | caller's |
| `requireEventSponsorAdmin` [3108](../functions/src/index.ts#L3108) | caller's |
| `getAdminReport` [3550](../functions/src/index.ts#L3550) | caller's |
| `verifyAdminRole` [adminAuth.ts:37](../src/lib/adminAuth.ts#L37) | **client**, own document only — the only Firestore read the browser performs |

**Firestore rules** ([firestore.rules](../firestore.rules)): a signed-in user may
read `admins/{uid}` where `uid == request.auth.uid`, and nothing else in the
database. All client writes are denied. Every other collection is
`read, write: if false` and reached only through the Admin SDK.

There are **no custom claims**. The role is re-read from Firestore on every
single call, which is why `removeAdminUser` ends access instantly — and why a
permission change will also take effect instantly, with no token refresh.

---

## 6. Proposed permission set

Grouped as `resource.action`, verbs consistent across resources. `*.export` is
marked because it cannot be enforced server-side without the change noted in
§4.3.

```
registrations.view                registrations.totals.view
registrations.cancel              registrations.export            ⚠ UI-only
registrations.groups.view         registrations.groups.edit
registrations.groups.cancel

payments.confirm                  payments.unconfirm
payments.status.view              payments.rail.switch
payments.paypal.reconcile         payments.paypal.configure

donations.view                    donations.attempts.view
donations.confirm                 donations.unconfirm
donations.hide                    donations.test.view
donations.export                                                  ⚠ UI-only

sponsors.view                     sponsors.edit
sponsors.confirm                  sponsors.delete
sponsors.export                                                   ⚠ UI-only
sponsors.enquiries.view           sponsors.enquiries.edit
sponsors.enquiries.delete         sponsors.enquiries.export        ⚠ UI-only

reports.donations.view

admins.self.view                  admins.view
admins.create                     admins.create.superadmin
admins.remove                     admins.remove.superadmin
```

### Mapping onto today's roles, so nothing changes on day one

| Role | Permissions |
| --- | --- |
| `staff` | everything above except `admins.create.superadmin` and `admins.remove.superadmin` |
| `superadmin` | everything |

That mapping reproduces current behaviour exactly, which makes it a safe first
commit: introduce the permission table and have the guards consult it, with both
existing roles expanding to the sets above. Only then add a narrower role.

### Four things the design has to decide

1. **`captureRacePayPalOrder` is unauthenticated and the dashboard uses it.**
   The payer's browser must be able to call it, so it cannot simply be put
   behind `payments.paypal.reconcile`. Either the dashboard's recovery path
   moves to an admin-only callable, or that path accepts that it is reachable by
   anyone holding a registration id and an order id.
2. **`ensurePayPalWebhook` fires on every dashboard mount.** If
   `payments.paypal.configure` becomes a real permission, the automatic call will
   start throwing `permission-denied` for anyone without it. It is already
   swallowed by a `.catch` that only logs, so nothing breaks visibly — but the
   console noise will be constant, and the call should move behind a check of
   the loaded permission set instead.
3. **`listEventSponsors` writes.** A `sponsors.view`-only account currently also
   triggers the seeding transaction. The seed should move out of the list call
   before `sponsors.view` and `sponsors.edit` are separated.
4. **`verifyAdminRole`'s coercion to `staff`** ([adminAuth.ts:44](../src/lib/adminAuth.ts#L44))
   must become an explicit allow-list before any third role exists. The client
   gate should fetch the permission set — `getAdminUserManagementAccessV2` is
   the natural place, renamed — and render nav and buttons from it, so the UI
   stops showing controls whose server call will refuse.

### Where the enforcement goes

The eleven inline role checks and the five `require*` helpers should collapse
into one `requirePermission(uid, "donations.confirm")` that loads the caller's
permission set once per invocation and throws `permission-denied` naming the
missing permission. The call sites already follow the same shape, so this is
mechanical; `adminUserAccess.ts` keeps the superadmin invariants, which are
rules about *who may change roles* rather than permissions themselves, and
should not be folded into the table.
