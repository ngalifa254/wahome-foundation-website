# Permission catalogue

The canonical list of permissions for every Wahome Foundation admin tool, and
the roles that bundle them.

**This repository owns the list.** The names live in one place,
[functions/src/permissions.ts](../functions/src/permissions.ts), which the
website's dashboard imports through
[src/lib/permissions.ts](../src/lib/permissions.ts) and which Student Center
(scholar-app) draws from too. The tables below are generated from that file by
`node functions/scripts/write-permission-docs.cjs`; if the two disagree, the
file is right and this needs regenerating.

The names come from the two audits — [docs/rbac-audit.md](rbac-audit.md)
section 6 for the website, and scholar-app's `docs/rbac-audit.md` section 8.1
for Student Center — and are reproduced verbatim, including Student Center's
snake_case verbs (`records.bulk_delete`, `team.manage_superadmins`), because
both repositories' planning documents already refer to them by those names.

## What changed, and when

**Phase 1 changed nothing about who may do what.** `superadmin` and
`staff-legacy` between them describe exactly what the two roles that existed
could already do. Every guard on this server was the same test — does
`admins/{uid}` exist and is its role `staff` or `superadmin` — so a staff
account passed all of them, and `staff-legacy` therefore holds every website
permission a superadmin does.

Student Center is the other half, and it is stricter: it put every
single-record delete, archiving a scholar, the programme settings and the
scoring weights behind the superadmin role, so `staff-legacy` withholds nine
Student Center permissions as well. Those nine are newer than the audits these
names come from. Withholding them changes nothing here — this dashboard
enforces no Student Center permission — and it is what keeps `staff-legacy` an
accurate statement of what a staff account may do, so that migrating an account
onto it hands nothing back.

**Phase 2 built the Team & roles screen, and made one access change.** The
website used to name three decisions about the administrator team for itself:
`admins.view`, `admins.create` with `admins.remove`, and
`admins.create.superadmin` with `admins.remove.superadmin`. Student Center
named the same three `team.view`, `team.manage` and `team.manage_superadmins`.
One screen now serves both apps, so one vocabulary does too: **the five
`admins.*` names were retired** in favour of the `team.*` three, which are
marked as belonging to both apps.

That narrows a staff account, deliberately and visibly. `team.manage` is a
superadmin permission, so **a staff member can see the team and can no longer
add or remove anyone.** It is the one thing phase 2 takes away, and
`permissionMatrix.test.cjs` pins it to exactly that one thing.

`admins.self.view` is not part of this. It answers a different question — what
may *I* do, rather than who is on the team — and every role holds it.

**`scholarship-officer` later gained three permissions:** `records.export`,
`records.bulk_edit` and `documents.delete`. The first two answer decision 5
below, which had left the role without CSVs because nobody had asked for
them. The third is the single delete this role holds, and it is a delete of
an attachment rather than of a record: the wrong report card on a child's
page is a thing to take down now. Nobody is assigned to this role yet, so
this changed no live account's access.

## The roles

<!-- generated:roles -->

| Role id | Name | Permissions | Assigned to |
| --- | --- | --: | --- |
| `superadmin` | Superadmin | 63 | the three superadmin accounts |
| `staff-legacy` | Staff (legacy) | 51 | every other existing admin |
| `race-coordinator` | Race coordinator | 21 | nobody yet |
| `finance` | Finance | 16 | nobody yet |
| `scholarship-officer` | Scholarship officer | 19 | nobody yet |
| `viewer` | Viewer | 16 | nobody yet |

<!-- /generated:roles -->

- **Superadmin** — every permission in both apps, including granting and
  removing the superadmin role itself.
- **Staff (legacy)** — read everything, create and edit records, confirm
  payments, upload documents, change a status one row or many at a time, and
  export. It manages no superadmin and, since phase 2, no team member at all;
  in Student Center it deletes nothing, archives nothing, and changes neither
  the programme settings nor the scoring weights. A compatibility role: it
  exists so nobody's access changed when permissions were named, not as a shape
  to give anyone new.
- **Race coordinator** — the race register and its groups, plus sponsors and
  sponsorship enquiries. Confirms M-Pesa payments by hand. No donations, no
  reports, no PayPal reconciliation, no team management.
- **Finance** — donations, payment confirmation, PayPal reconciliation and the
  donations report. Reads the race register to reach the payments on it, but
  cannot change a registration or a group.
- **Scholarship officer** — applicants, scholars, past beneficiaries, their
  documents and the resource library in Student Center: view, create and edit,
  plus CSV exports and multi-row status changes. May detach a document; may
  not delete an applicant, scholar, beneficiary or resource. No archiving, no
  purge, no scoring, no bulk delete, no team management, and nothing on the
  website dashboard.
- **Viewer** — reads both apps and changes nothing. No exports, so nobody
  holding this role can take personal data off either system beyond what a
  screen already shows them.

The four roles below `staff-legacy` are **defined but assigned to nobody**.
Seeding a role grants nothing: a role only takes effect once an `admins/{uid}`
document names it in its `roles` array.

Every role carries `admins.self.view`. That is the dashboard asking the server
who it is talking to; without it the shell cannot finish loading, so it is
plumbing rather than a privilege.

### Custom roles

Anything that is not in the list above is a custom role, created on the Roles
tab and stored in `roles/{roleId}`. The rules, in
[functions/src/customRoles.ts](../functions/src/customRoles.ts):

- The id is derived from the name — "Fundraising lead" becomes
  `fundraising-lead` — and **never changes afterwards**, so renaming a role
  does not strand the members holding it.
- An id may not collide with a built-in role. Resolution reads the built-ins
  from code and ignores the document, so a `roles/finance` document would be
  listed by the screen and enforced by nothing.
- A role must grant at least one permission. A member holding only empty roles
  resolves to no permissions and is signed straight back out, which reads as a
  broken dashboard rather than as an empty role.
- A role may only grant `team.manage_superadmins` if the person writing it
  holds `team.manage_superadmins`. Otherwise anyone who can edit roles could
  write themselves one that grants the superadmin role.
- A role assigned to anybody cannot be deleted.

## The catalogue

<!-- generated:catalogue -->

### Website (31)

| Permission | super | staff-legacy | race | finance | scholar | viewer | Covers |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | --- |
| `registrations.view` | ✓ | ✓ | ✓ | ✓ | — | ✓ | List race registrations with participant contact details |
| `registrations.totals.view` | ✓ | ✓ | ✓ | ✓ | — | ✓ | See the money received and expected tiles |
| `registrations.cancel` | ✓ | ✓ | ✓ | — | — | — | Cancel an individual entry, keeping its payment history |
| `registrations.export` | ✓ | ✓ | ✓ | — | — | — | Export the race register to Excel |
| `registrations.groups.view` | ✓ | ✓ | ✓ | ✓ | — | ✓ | List race groups with their contact details and price breakdown |
| `registrations.groups.edit` | ✓ | ✓ | ✓ | — | — | — | Preview and withdraw a participant from a group, re-pricing it |
| `registrations.groups.cancel` | ✓ | ✓ | ✓ | — | — | — | Cancel a whole group and release any open PayPal order |
| `payments.confirm` | ✓ | ✓ | ✓ | ✓ | — | — | Mark a race registration or a whole group as paid |
| `payments.unconfirm` | ✓ | ✓ | ✓ | ✓ | — | — | Return a hand-confirmed registration to pending |
| `payments.status.view` | ✓ | ✓ | ✓ | ✓ | — | ✓ | Read the payment status and receipt of a registration or group |
| `payments.rail.switch` | ✓ | ✓ | ✓ | — | — | — | Release an abandoned PayPal order and move the entry to M-Pesa |
| `payments.paypal.reconcile` | ✓ | ✓ | — | ✓ | — | — | Look a PayPal capture up and apply it to a registration, group or donation |
| `payments.paypal.configure` | ✓ | ✓ | — | — | — | — | Register the signed PayPal webhook for the live REST app |
| `donations.view` | ✓ | ✓ | — | ✓ | — | ✓ | List general donations with donor name and email |
| `donations.attempts.view` | ✓ | ✓ | — | ✓ | — | ✓ | List pending and failed checkout attempts (legacy view) |
| `donations.confirm` | ✓ | ✓ | — | ✓ | — | — | Confirm a non-PayPal donation by hand |
| `donations.unconfirm` | ✓ | ✓ | — | ✓ | — | — | Return a hand-confirmed donation to pending |
| `donations.hide` | ✓ | ✓ | — | ✓ | — | — | Take a donation off the list without deleting the record |
| `donations.test.view` | ✓ | ✓ | — | ✓ | — | — | Include test donation records in the list |
| `donations.export` | ✓ | ✓ | — | ✓ | — | — | Export general donations to Excel |
| `sponsors.view` | ✓ | ✓ | ✓ | — | — | ✓ | List event sponsors |
| `sponsors.edit` | ✓ | ✓ | ✓ | — | — | — | Add or change an event sponsor |
| `sponsors.confirm` | ✓ | ✓ | ✓ | — | — | — | Move a sponsor from Pledged to Confirmed |
| `sponsors.delete` | ✓ | ✓ | ✓ | — | — | — | Delete an event sponsor outright |
| `sponsors.export` | ✓ | ✓ | ✓ | — | — | — | Export event sponsors to Excel |
| `sponsors.enquiries.view` | ✓ | ✓ | ✓ | — | — | ✓ | List sponsorship enquiries with contact and billing details |
| `sponsors.enquiries.edit` | ✓ | ✓ | ✓ | — | — | — | Correct an enquiry's details, status or sponsorship package |
| `sponsors.enquiries.delete` | ✓ | ✓ | ✓ | — | — | — | Delete a sponsorship enquiry outright |
| `sponsors.enquiries.export` | ✓ | ✓ | ✓ | — | — | — | Export sponsorship enquiries to Excel |
| `reports.donations.view` | ✓ | ✓ | — | ✓ | — | ✓ | Open the donations report for a date range |
| `admins.self.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | Read one's own role and permissions |

### Student Center (29)

| Permission | super | staff-legacy | race | finance | scholar | viewer | Covers |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | --- |
| `applicants.view` | ✓ | ✓ | — | — | ✓ | ✓ | List, detail, dashboard counts and the ranked view |
| `applicants.create` | ✓ | ✓ | — | — | ✓ | — | The new-applicant wizard and its submit |
| `applicants.edit` | ✓ | ✓ | — | — | ✓ | — | Field edits and single status changes |
| `applicants.status` | ✓ | ✓ | — | — | ✓ | — | Status changes only, for a reviewer who may triage but not edit fields (an optional split of applicants.edit) |
| `applicants.delete` | ✓ | — | — | — | — | — | Delete one applicant |
| `applicants.purge` | ✓ | — | — | — | — | — | Clear every applicant — the most destructive action in the app |
| `applicants.promote` | ✓ | ✓ | — | — | ✓ | — | Add a selected applicant to the scholars |
| `scholars.view` | ✓ | ✓ | — | — | ✓ | ✓ | List, detail and the dashboard band |
| `scholars.create` | ✓ | ✓ | — | — | ✓ | — | Create a scholar |
| `scholars.edit` | ✓ | ✓ | — | — | ✓ | — | Field edits, programme status and activity notes |
| `scholars.archive` | ✓ | — | — | — | — | — | Archive a scholar: copies to past beneficiaries, then deletes |
| `scholars.delete` | ✓ | — | — | — | — | — | Delete one scholar |
| `beneficiaries.view` | ✓ | ✓ | — | — | ✓ | ✓ | List and detail of past beneficiaries |
| `beneficiaries.create` | ✓ | ✓ | — | — | ✓ | — | Create a past beneficiary |
| `beneficiaries.edit` | ✓ | ✓ | — | — | ✓ | — | Edit a past beneficiary |
| `beneficiaries.delete` | ✓ | — | — | — | — | — | Delete one past beneficiary |
| `documents.view` | ✓ | ✓ | — | — | ✓ | ✓ | Fetch a photo, report card or document |
| `documents.upload` | ✓ | ✓ | — | — | ✓ | — | Attach a document, report card or photo |
| `documents.delete` | ✓ | ✓ | — | — | ✓ | — | Detach a document and remove the stored object |
| `resources.view` | ✓ | ✓ | — | — | ✓ | ✓ | Folders, form templates and managed files |
| `resources.edit` | ✓ | ✓ | — | — | ✓ | — | Upload and rename templates and managed files |
| `resources.delete` | ✓ | — | — | — | — | — | Delete a form template or a managed file, and the stored object behind it |
| `settings.view` | ✓ | ✓ | — | — | — | ✓ | Read the Programme & scoring sheet |
| `settings.edit` | ✓ | — | — | — | — | — | Programme dates, quota and organisation details |
| `scoring.edit` | ✓ | — | — | — | — | — | Change the four scoring weights |
| `scoring.recompute` | ✓ | — | — | — | — | — | Rewrite total_score across every applicant |
| `records.export` | ✓ | ✓ | — | — | ✓ | — | CSV of a list or a selection |
| `records.bulk_edit` | ✓ | ✓ | — | — | ✓ | — | Multi-row status change |
| `records.bulk_delete` | ✓ | — | — | — | — | — | Multi-row delete, required in addition to the per-collection delete permission |

### Both apps (3)

| Permission | super | staff-legacy | race | finance | scholar | viewer | Covers |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | --- |
| `team.view` | ✓ | ✓ | — | — | — | — | See the team list, the roles and the audit log |
| `team.manage` | ✓ | — | — | — | — | — | Add and remove members, change a member's roles, and create, edit and delete custom roles |
| `team.manage_superadmins` | ✓ | — | — | — | — | — | Give or take away the superadmin role |

<!-- /generated:catalogue -->

## What is actually enforced today

Phase 1 replaced five guard helpers and six inlined copies with
`requirePermission`, so the website's permissions are checked on the server at
the call site. Not all of them are, and the gaps are deliberate:

| Permission | Enforced where | Note |
| --- | --- | --- |
| The website permissions behind a callable | Server, at the call site | `requirePermission` / `requireAccess` in [functions/src/index.ts](../functions/src/index.ts) |
| `team.view`, `team.manage`, `team.manage_superadmins` | Server, at the call site | The eight Team & roles callables. `team.manage_superadmins` is a second check inside four of them. |
| `registrations.totals.view` | Nowhere | The money tiles are summed in the browser from what `listEventRegistrations` already returned. Separating them needs a server-side aggregate first. |
| `registrations.export`, `donations.export`, `sponsors.export`, `sponsors.enquiries.export` | Nowhere | Every export is built in the browser from data already fetched. Anyone who can see a view can export it, byte for byte. Separating export from view means the list callables must stop returning the personal columns, or the export must move behind its own callable. |
| `payments.paypal.reconcile`, for the registration recovery path | **Client only** | `captureRacePayPalOrder` is deliberately unauthenticated — a participant paying their own entry fee is never signed in — so the dashboard's recovery button is the only place it can be gated. This is the one client-side check in the dashboard that is not merely a hint, and the reason it should get an admin-only callable of its own. |
| The Student Center permissions | Nowhere, here | This repository owns the names; scholar-app enforces them, as of its own phase 1. Nothing on this dashboard checks one, apart from the three `team.*` names it shares. |

Everywhere else, the dashboard hides what a role cannot do and the server
refuses it anyway. The button is never the control.

## Where the data lives

### `admins/{uid}`

| Field | Type | Written by | Notes |
| --- | --- | --- | --- |
| `role` | `"staff" \| "superadmin"` | `addTeamMember`, `setTeamMemberRoles` | Kept for compatibility, and still the fallback when `roles` is absent. **Always written together with `roles`**, as `"superadmin"` when they hold that role and `"staff"` otherwise. |
| `roles` | `string[]` | `addTeamMember`, `setTeamMemberRoles`, `scripts/migrate-admin-roles.cjs` | The role ids this account holds. Preferred over `role`, except that `role: "superadmin"` still wins outright — see below. |
| `email`, `displayName` | string | `addTeamMember`, `scripts/migrate-admin-roles.cjs` | Copies; Firebase Auth is the source of truth. A record created by hand in the console usually holds only a `role`, so the migration fills these in from Auth where they are missing. A stored value is never overwritten. |
| `createdBy`, `createdAt` | string, timestamp | `addTeamMember` | Who invited them, and when. |

### `roles/{roleId}`

`{name, description, permissions[], builtIn}`. The six built-ins are written by
`scripts/seed-rbac-roles.cjs`; custom roles are written by `saveCustomRole`,
which also stamps `createdAt`/`createdBy` and `updatedAt`/`updatedBy`.

**Access does not depend on the built-in documents.** `resolvePermissions`
reads those roles out of code, so a missing, edited or corrupted seed can
neither lock a superadmin out nor quietly widen a role. They are written so the
Roles tab can show the built-ins beside the custom ones, and so the permission
sets are visible in the console. Only a role id that is *not* built in is
looked up in Firestore — and for a custom role, the document **is** the
definition.

### `auditLog/{autoId}`

Every write the Team & roles screen makes:

| Field | Notes |
| --- | --- |
| `at` | Server timestamp. The only field the log is ordered by. |
| `action` | One of `member.added`, `member.roles_changed`, `member.removed`, `role.created`, `role.updated`, `role.deleted`. |
| `actorUid`, `actorEmail`, `actorName` | Who did it. The uid is the part that identifies them; the other two are a convenience and may be empty. |
| `targetType`, `targetId`, `targetLabel` | What it was done to, and what that thing was called **at the time**. |
| `before`, `after` | The roles, or the role's name, description and permissions. `null` on the side where the thing did not exist. |
| `summary` | The change in one finished sentence, written when it happened and **never recomputed** — a role can be renamed or deleted and a member removed, so a log of ids alone would be unreadable a month later. |

A failed audit write is logged to the function logs and swallowed. The change it
describes has already committed, so throwing would tell the caller their change
failed when it did not.

Client reads of `roles` and `auditLog` are denied by the catch-all rule in
[firestore.rules](../firestore.rules); both are reached only through the Admin
SDK.

## How a permission set is resolved

In order, from [functions/src/permissions.ts](../functions/src/permissions.ts):

1. `role === "superadmin"`, or `roles` contains `"superadmin"` → every
   permission. Checked first so an account that has not been migrated is
   unaffected.
2. Otherwise, `roles` is non-empty → the union of those roles' permissions. A
   built-in id is read from code; any other id is looked up in `roles/{roleId}`;
   an id in neither contributes nothing.
3. Otherwise, `role === "staff"` → `staff-legacy`, so an account keeps working
   before the migration runs.
4. Otherwise — an unknown role, a missing role, an empty document → **no
   permissions at all**.

Rule 1 was a wart in phase 1: narrowing `roles` without clearing `role` left a
superadmin resolving to everything. Phase 2 closed it from the writing side —
`addTeamMember` and `setTeamMemberRoles` write both fields together, so a
demotion is a real demotion — and `holdsSuperadmin` in
[functions/src/teamChanges.ts](../functions/src/teamChanges.ts) reads them in
the same order resolution does, so the screen and the server can never disagree
about who is a superadmin. The rule itself stays, because an account edited by
hand in the console may still carry only the legacy field.

There are no custom claims. The set is re-read from Firestore on every call, so
a change takes effect at once with no token refresh — which is also why
`removeTeamMember` ends access immediately.

## Running the scripts

None of them assumes a project, and the two that write need the project named
twice. A dry run is always the default.

```bash
# Seed the six built-in roles into roles/{roleId}. Idempotent.
node functions/scripts/seed-rbac-roles.cjs --project wahome-foundation-dev
node functions/scripts/seed-rbac-roles.cjs --project wahome-foundation-dev --apply --confirm wahome-foundation-dev

# Give every admin a roles array beside its role field. Prints the diff first.
node functions/scripts/migrate-admin-roles.cjs --project wahome-foundation-dev
node functions/scripts/migrate-admin-roles.cjs --project wahome-foundation-dev --apply --confirm wahome-foundation-dev

# The starter sponsors, moved out of listEventSponsors' read path.
node functions/scripts/seed-event-sponsors.cjs --project wahome-foundation-dev

# Rewrite the tables in this document from the catalogue. Needs a build first.
npm --prefix functions run build
node functions/scripts/write-permission-docs.cjs
```

`migrate-admin-roles.cjs` also checks the superadmins against the three
expected accounts and **refuses to apply if they do not match**, because who
holds superadmin is a fact about the team that should be confirmed by eye
before anything is written. The check only ever reports: the script never
changes a `role` field.

The three are matched **on uid, exactly** — not on email or name. One of them
carries no email on its Firestore record at all, emails change, and a substring
match on a name would let a new account with a familiar address pass the check.
The uid is both the `admins/{uid}` document id and the Firebase Auth uid, and it
does not change. The emails in `EXPECTED_SUPERADMINS` are labels for the output
and are never matched against.

The same run fills in a missing `email` or `displayName` from Firebase Auth, so
the team list and the output of this script have something to call each person.
The dry run prints every field it would fill, marked `[from Firebase Auth]`.

Run against production by substituting `--project wahome-foundation`. Read the
dry run first.

## Decisions worth a second look

These were judgement calls. Each is a row to move, not a name to change.

1. **`race-coordinator` holds `payments.rail.switch`.** It touches PayPal,
   which is otherwise finance's business — but `confirmRaceRegistration`
   refuses a registration still holding an abandoned PayPal order and tells the
   caller to switch it, so without this the coordinator is blocked by the very
   registrations they exist to confirm.
2. **`finance` holds `registrations.view`, `registrations.totals.view` and
   `registrations.groups.view`.** Not asked for, but `payments.confirm` acts on
   a registration and the register is the only way to find one, so the
   permission would otherwise be unreachable. Read-only in every case.
3. **`viewer` holds `documents.view`.** It is the most sensitive read in either
   app — report cards and photos — but it is also how a detail page fetches
   them, so a viewer without it sees broken records rather than fewer of them.
4. **`viewer` does not hold `team.view`.** A board member or auditor does not
   need the staff list. `staff-legacy` does hold it.
5. **`scholarship-officer` holds `records.export`, `records.bulk_edit` and
   `documents.delete`.** The export and the bulk edit are the ordinary shape
   of the job, granted once they were asked for. `documents.delete` is the
   one delete in the role, and the argument for it is that an attachment is
   not a record: a wrong file is corrected by removing it and uploading the
   right one, while a deleted applicant is simply gone. `records.bulk_delete`
   stays superadmin-only and would be inert here regardless, because it is
   required *in addition to* the per-collection delete permission, and this
   role holds none of those.
6. **Staff lost the ability to add and remove administrators.** The one access
   change in phase 2, and the only reading of "changes need `team.manage`" that
   is available, because `team.manage` has been a superadmin permission since
   phase 1. If staff should keep it, the fix is one line: take `team.manage`
   out of `SUPERADMIN_ONLY_PERMISSIONS`. Both apps would be affected, since
   scholar-app reads the same list.
7. **Editing a superadmin's roles needs `team.manage_superadmins`, even to add
   an unrelated role alongside.** The looser reading — allow it, since nothing
   is being granted that the member does not already hold — turns on the
   difference between a grant and a re-save, which is not a difference anyone
   reading the screen would see.
8. **The audit log is one page ordered by time, filtered by person in the
   browser.** Filtering on the server would mean a composite index for a log
   that a small team will not fill. The page is 200 entries by default and 500
   at most.
