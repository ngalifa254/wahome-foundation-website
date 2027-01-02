/*
 * The canonical permission catalogue for every Wahome Foundation admin tool.
 *
 * This repository owns the list. The website's dashboard and Student Center
 * (scholar-app) both draw their permission names from here, so the two apps can
 * never disagree about what a permission is called or which role bundles it.
 * docs/rbac-permissions.md is written from this file and must be regenerated
 * when it changes.
 *
 * The names come straight from the two audits: docs/rbac-audit.md section 6 for
 * the website, and scholar-app's docs/rbac-audit.md section 8.1 for Student
 * Center. They are reproduced verbatim, including Student Center's
 * snake_case verbs ("records.bulk_delete"), because each repository's planning
 * documents already refer to them by those names.
 *
 * This module is deliberately free of firebase-admin, firebase-functions and
 * every other runtime import: the browser bundle imports it through
 * src/lib/permissions.ts, and the Firestore rules reference reads it by eye.
 * Keep it pure.
 *
 * BUILT_IN_ROLES["staff-legacy"] is a snapshot of what a "staff" account
 * could do in both apps when phase 1 named these permissions, and
 * "superadmin" holds everything, exactly as it did. Phase 2 changed that
 * snapshot once, and only once: managing the administrator team moved from
 * the website's own admins.* names onto team.manage, which staff-legacy does
 * not hold. See the note above admins.self.view.
 */

/**
 * Which admin tool enforces a permission.
 *
 * "both" is for the few that each app checks for itself against the same
 * name. Team and roles is the only such area today: phase 2 built one Team &
 * roles screen in the dashboard, and scholar-app gates its own team screen on
 * the same three names, so a role granting them grants them everywhere.
 */
export type PermissionApp = "website" | "student-center" | "both";

/** One permission: its name, the app that enforces it, and what it covers. */
export interface PermissionEntry {
  readonly name: string;
  readonly app: PermissionApp;
  readonly summary: string;
}

/**
 * Every permission in both apps.
 *
 * This is the single source of truth. Everything else in this module is
 * derived from it, as is docs/rbac-permissions.md.
 */
export const PERMISSION_CATALOGUE = [
  // ── Website: race registrations and groups ──────────────────────────────
  {name: "registrations.view", app: "website",
    summary: "List race registrations with participant contact details"},
  {name: "registrations.totals.view", app: "website",
    summary: "See the money received and expected tiles"},
  {name: "registrations.cancel", app: "website",
    summary: "Cancel an individual entry, keeping its payment history"},
  {name: "registrations.export", app: "website",
    summary: "Export the race register to Excel"},
  {name: "registrations.groups.view", app: "website",
    summary: "List race groups with their contact details and price breakdown"},
  {name: "registrations.groups.edit", app: "website",
    summary: "Preview and withdraw a participant from a group, re-pricing it"},
  {name: "registrations.groups.cancel", app: "website",
    summary: "Cancel a whole group and release any open PayPal order"},

  // ── Website: payments ───────────────────────────────────────────────────
  {name: "payments.confirm", app: "website",
    summary: "Mark a race registration or a whole group as paid"},
  {name: "payments.unconfirm", app: "website",
    summary: "Return a hand-confirmed registration to pending"},
  {name: "payments.status.view", app: "website",
    summary: "Read the payment status and receipt of a registration or group"},
  {name: "payments.rail.switch", app: "website",
    summary: "Release an abandoned PayPal order and move the entry to M-Pesa"},
  {name: "payments.paypal.reconcile", app: "website",
    summary: "Look a PayPal capture up and apply it to a registration, " +
      "group or donation"},
  {name: "payments.paypal.configure", app: "website",
    summary: "Register the signed PayPal webhook for the live REST app"},

  // ── Website: general donations ──────────────────────────────────────────
  {name: "donations.view", app: "website",
    summary: "List general donations with donor name and email"},
  {name: "donations.attempts.view", app: "website",
    summary: "List pending and failed checkout attempts (legacy view)"},
  {name: "donations.confirm", app: "website",
    summary: "Confirm a non-PayPal donation by hand"},
  {name: "donations.unconfirm", app: "website",
    summary: "Return a hand-confirmed donation to pending"},
  {name: "donations.hide", app: "website",
    summary: "Take a donation off the list without deleting the record"},
  {name: "donations.test.view", app: "website",
    summary: "Include test donation records in the list"},
  {name: "donations.export", app: "website",
    summary: "Export general donations to Excel"},

  // ── Website: sponsors and sponsor enquiries ─────────────────────────────
  {name: "sponsors.view", app: "website",
    summary: "List event sponsors"},
  {name: "sponsors.edit", app: "website",
    summary: "Add or change an event sponsor"},
  {name: "sponsors.confirm", app: "website",
    summary: "Move a sponsor from Pledged to Confirmed"},
  {name: "sponsors.delete", app: "website",
    summary: "Delete an event sponsor outright"},
  {name: "sponsors.export", app: "website",
    summary: "Export event sponsors to Excel"},
  {name: "sponsors.enquiries.view", app: "website",
    summary: "List sponsorship enquiries with contact and billing details"},
  {name: "sponsors.enquiries.edit", app: "website",
    summary: "Correct an enquiry's details, status or sponsorship package"},
  {name: "sponsors.enquiries.delete", app: "website",
    summary: "Delete a sponsorship enquiry outright"},
  {name: "sponsors.enquiries.export", app: "website",
    summary: "Export sponsorship enquiries to Excel"},

  // ── Website: reports ────────────────────────────────────────────────────
  {name: "reports.donations.view", app: "website",
    summary: "Open the donations report for a date range"},

  /*
   * ── Website: the signed-in account ───────────────────────────────────
   *
   * The five admins.* permissions that used to sit here -- admins.view,
   * admins.create, admins.create.superadmin, admins.remove and
   * admins.remove.superadmin -- were the website's own names for managing the
   * administrator team. Phase 2 replaced the Add user form with one Team &
   * roles screen covering both apps, so they were retired in favour of
   * team.view, team.manage and team.manage_superadmins, which Student Center
   * already used for the same three decisions. One screen, one vocabulary.
   *
   * This narrows a staff account, deliberately: team.manage is a superadmin
   * permission, so a staff member can still see the team but no longer adds
   * or removes anyone. It is the one access change phase 2 makes.
   */
  {name: "admins.self.view", app: "website",
    summary: "Read one's own role and permissions"},

  // ── Student Center: applicants ──────────────────────────────────────────
  {name: "applicants.view", app: "student-center",
    summary: "List, detail, dashboard counts and the ranked view"},
  {name: "applicants.create", app: "student-center",
    summary: "The new-applicant wizard and its submit"},
  {name: "applicants.edit", app: "student-center",
    summary: "Field edits and single status changes"},
  {name: "applicants.status", app: "student-center",
    summary: "Status changes only, for a reviewer who may triage but not " +
      "edit fields (an optional split of applicants.edit)"},
  {name: "applicants.delete", app: "student-center",
    summary: "Delete one applicant"},
  {name: "applicants.purge", app: "student-center",
    summary: "Clear every applicant — the most destructive action in the app"},
  {name: "applicants.promote", app: "student-center",
    summary: "Add a selected applicant to the scholars"},

  // ── Student Center: scholars ────────────────────────────────────────────
  {name: "scholars.view", app: "student-center",
    summary: "List, detail and the dashboard band"},
  {name: "scholars.create", app: "student-center",
    summary: "Create a scholar"},
  {name: "scholars.edit", app: "student-center",
    summary: "Field edits, programme status and activity notes"},
  {name: "scholars.archive", app: "student-center",
    summary: "Archive a scholar: copies to past beneficiaries, then deletes"},
  {name: "scholars.delete", app: "student-center",
    summary: "Delete one scholar"},

  // ── Student Center: past beneficiaries ──────────────────────────────────
  {name: "beneficiaries.view", app: "student-center",
    summary: "List and detail of past beneficiaries"},
  {name: "beneficiaries.create", app: "student-center",
    summary: "Create a past beneficiary"},
  {name: "beneficiaries.edit", app: "student-center",
    summary: "Edit a past beneficiary"},
  {name: "beneficiaries.delete", app: "student-center",
    summary: "Delete one past beneficiary"},

  // ── Student Center: documents ───────────────────────────────────────────
  {name: "documents.view", app: "student-center",
    summary: "Fetch a photo, report card or document"},
  {name: "documents.upload", app: "student-center",
    summary: "Attach a document, report card or photo"},
  {name: "documents.delete", app: "student-center",
    summary: "Detach a document and remove the stored object"},

  // ── Student Center: resources ───────────────────────────────────────────
  {name: "resources.view", app: "student-center",
    summary: "Folders, form templates and managed files"},
  {name: "resources.edit", app: "student-center",
    summary: "Upload and rename templates and managed files"},
  {name: "resources.delete", app: "student-center",
    summary: "Delete a form template or a managed file, and the stored " +
      "object behind it"},

  // ── Student Center: settings and scoring ────────────────────────────────
  {name: "settings.view", app: "student-center",
    summary: "Read the Programme & scoring sheet"},
  {name: "settings.edit", app: "student-center",
    summary: "Programme dates, quota and organisation details"},
  {name: "scoring.edit", app: "student-center",
    summary: "Change the four scoring weights"},
  {name: "scoring.recompute", app: "student-center",
    summary: "Rewrite total_score across every applicant"},

  // ── Student Center: records ─────────────────────────────────────────────
  {name: "records.export", app: "student-center",
    summary: "CSV of a list or a selection"},
  {name: "records.bulk_edit", app: "student-center",
    summary: "Multi-row status change"},
  {name: "records.bulk_delete", app: "student-center",
    summary: "Multi-row delete, required in addition to the per-collection " +
      "delete permission"},

  // ── Both apps: team and roles ───────────────────────────────────────────
  {name: "team.view", app: "both",
    summary: "See the team list, the roles and the audit log"},
  {name: "team.manage", app: "both",
    summary: "Add and remove members, change a member's roles, and create, " +
      "edit and delete custom roles"},
  {name: "team.manage_superadmins", app: "both",
    summary: "Give or take away the superadmin role"},
] as const satisfies readonly PermissionEntry[];

/** Every permission name in the catalogue. */
export type Permission = (typeof PERMISSION_CATALOGUE)[number]["name"];

/** Every permission name, in catalogue order. */
export const PERMISSIONS: readonly Permission[] =
  PERMISSION_CATALOGUE.map((entry) => entry.name);

const PERMISSION_NAMES: ReadonlySet<string> = new Set<string>(PERMISSIONS);

/**
 * The permissions a staff account does not hold.
 *
 * Everything else in the catalogue is available to a "staff" account in one
 * app or the other, so staff-legacy is the catalogue minus these twelve.
 *
 * All twelve read on Student Center except the last two, which both apps now
 * check. Nine of them are newer than the audit that named them: scholar-app
 * put every single-record delete, archiving a scholar,
 * the programme settings and the scoring weights behind the superadmin role
 * after this list was first written, so its own audit's section 6 table -- bulk
 * delete, clear-all and superadmin membership -- no longer describes the
 * difference between its roles.
 *
 * Adding them here changes nothing about the dashboard, which enforces no
 * Student Center permission: it makes staff-legacy an accurate statement of
 * what a staff account may do, so that migrating an account onto it hands
 * nothing back. Grant one of these to staff-legacy and the next account
 * migrated quietly regains an action scholar-app refuses it.
 */
export const SUPERADMIN_ONLY_PERMISSIONS: readonly Permission[] = [
  /*
   * In catalogue order, so that the catalogue minus staff-legacy is this list
   * exactly.
   */
  "applicants.delete",
  "applicants.purge",
  "scholars.archive",
  "scholars.delete",
  "beneficiaries.delete",
  "resources.delete",
  "settings.edit",
  "scoring.edit",
  "scoring.recompute",
  "records.bulk_delete",
  "team.manage",
  "team.manage_superadmins",
];

const SUPERADMIN_ONLY: ReadonlySet<string> =
  new Set<string>(SUPERADMIN_ONLY_PERMISSIONS);

/** A role as it is stored, in code for the built-ins and in roles/{roleId}. */
export interface RoleDefinition {
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly Permission[];
  readonly builtIn: boolean;
}

/** The id of a role this repository defines in code. */
export type BuiltInRoleId =
  | "superadmin"
  | "staff-legacy"
  | "race-coordinator"
  | "finance"
  | "scholarship-officer"
  | "viewer";

/*
 * The four roles below are defined but assigned to nobody. They exist so the
 * shapes are agreed and seeded before anyone is moved onto them; until an
 * admins/{uid} document names one, they change nothing about anyone.
 *
 * Each one carries admins.self.view. That is the dashboard asking the server
 * who it is talking to, and without it the shell cannot finish loading, so it
 * belongs to every role rather than being a privilege.
 */

/** Runs the race: the register, its groups, sponsors and their enquiries. */
const RACE_COORDINATOR_PERMISSIONS: readonly Permission[] = [
  "admins.self.view",
  "registrations.view",
  "registrations.totals.view",
  "registrations.cancel",
  "registrations.export",
  "registrations.groups.view",
  "registrations.groups.edit",
  "registrations.groups.cancel",
  "payments.status.view",
  "payments.confirm",
  "payments.unconfirm",
  /*
   * Switching an abandoned PayPal order back to M-Pesa is kept here, even
   * though it touches PayPal, because confirmRaceRegistration refuses a record
   * still holding an order and tells the caller to switch it. Without this the
   * coordinator is stopped by the very registrations they exist to confirm.
   */
  "payments.rail.switch",
  "sponsors.view",
  "sponsors.edit",
  "sponsors.confirm",
  "sponsors.delete",
  "sponsors.export",
  "sponsors.enquiries.view",
  "sponsors.enquiries.edit",
  "sponsors.enquiries.delete",
  "sponsors.enquiries.export",
];

/** Handles the money: donations, payment confirmation and the reports. */
const FINANCE_PERMISSIONS: readonly Permission[] = [
  "admins.self.view",
  /*
   * Read-only on the register and its groups. Confirming a race payment acts
   * on a registration, and the register is the only way to find one, so
   * payments.confirm without registrations.view would be unreachable.
   */
  "registrations.view",
  "registrations.totals.view",
  "registrations.groups.view",
  "payments.status.view",
  "payments.confirm",
  "payments.unconfirm",
  "payments.paypal.reconcile",
  "donations.view",
  "donations.attempts.view",
  "donations.confirm",
  "donations.unconfirm",
  "donations.hide",
  "donations.test.view",
  "donations.export",
  "reports.donations.view",
];

/** Runs the scholarship programme in Student Center. No destructive actions. */
const SCHOLARSHIP_OFFICER_PERMISSIONS: readonly Permission[] = [
  "admins.self.view",
  "applicants.view",
  "applicants.create",
  "applicants.edit",
  "applicants.status",
  "applicants.promote",
  "scholars.view",
  "scholars.create",
  "scholars.edit",
  "beneficiaries.view",
  "beneficiaries.create",
  "beneficiaries.edit",
  "documents.view",
  "documents.upload",
  "resources.view",
  /*
   * Upload and rename, not delete. resources.manage used to carry deletion
   * with it, which made this role impossible to express: an officer who may
   * tidy the resource library should not be able to empty it.
   */
  "resources.edit",
];

/** Reads both apps and changes nothing. No exports. */
const VIEWER_PERMISSIONS: readonly Permission[] = [
  "admins.self.view",
  "registrations.view",
  "registrations.totals.view",
  "registrations.groups.view",
  "payments.status.view",
  "donations.view",
  "donations.attempts.view",
  "sponsors.view",
  "sponsors.enquiries.view",
  "reports.donations.view",
  "applicants.view",
  "scholars.view",
  "beneficiaries.view",
  /*
   * documents.view is how a photo or report card is fetched for a detail page,
   * so a viewer without it sees broken records rather than fewer of them. It
   * is also the most sensitive read in either app, and the first entry to
   * reconsider if a viewer should see less than a scholar page shows.
   */
  "documents.view",
  "resources.view",
  "settings.view",
];

/**
 * The roles whose permission sets live in code rather than in Firestore.
 *
 * Resolution prefers these over the roles/{roleId} documents on purpose. The
 * seed script writes them to Firestore so a future admin screen can list them,
 * but nothing about access depends on that write having happened: a missing or
 * edited seed can neither lock a superadmin out nor quietly widen a role.
 */
export const BUILT_IN_ROLES: Readonly<Record<BuiltInRoleId, RoleDefinition>> = {
  "superadmin": {
    name: "Superadmin",
    description:
      "Every permission in both apps, including granting and removing the " +
      "superadmin role itself.",
    permissions: PERMISSIONS,
    builtIn: true,
  },
  "staff-legacy": {
    /*
     * The id stays staff-legacy: it is written into admins/{uid}.roles, seeded
     * into roles/{roleId} and named by adminRoleMigration, so renaming it
     * would strand every account holding it. Only the label people read
     * changed, because "(legacy)" described the migration to whoever built it
     * and described nothing to the staff member looking at their own row.
     */
    name: "Staff",
    description:
      "What a staff account can do: read everything, create and edit " +
      "records, confirm payments, upload documents, change a status one row " +
      "or many at a time, and export. It grants and removes no superadmin, " +
      "and in Student Center it deletes nothing, archives nothing, and " +
      "changes neither the programme settings nor the scoring weights.",
    permissions: PERMISSIONS.filter((name) => !SUPERADMIN_ONLY.has(name)),
    builtIn: true,
  },
  "race-coordinator": {
    name: "Race coordinator",
    description:
      "The race register and its groups, plus sponsors and sponsorship " +
      "enquiries. Confirms M-Pesa payments by hand. No donations, no " +
      "reports, no PayPal reconciliation, no team management.",
    permissions: RACE_COORDINATOR_PERMISSIONS,
    builtIn: true,
  },
  "finance": {
    name: "Finance",
    description:
      "Donations, payment confirmation and PayPal reconciliation, and the " +
      "donations report. Reads the race register to reach the payments on " +
      "it, but cannot change a registration or a group.",
    permissions: FINANCE_PERMISSIONS,
    builtIn: true,
  },
  "scholarship-officer": {
    name: "Scholarship officer",
    description:
      "Applicants, scholars, past beneficiaries, their documents and the " +
      "resource library in Student Center: view, create and edit. No " +
      "deletes, no archiving, no purge, no scoring, no team management, and " +
      "nothing on the website dashboard.",
    permissions: SCHOLARSHIP_OFFICER_PERMISSIONS,
    builtIn: true,
  },
  "viewer": {
    name: "Viewer",
    description:
      "Reads both apps and changes nothing. No exports, so nobody holding " +
      "this role can take personal data off either system beyond what a " +
      "screen already shows them.",
    permissions: VIEWER_PERMISSIONS,
    builtIn: true,
  },
};

/** The built-in role ids, for scripts and validation. */
export const BUILT_IN_ROLE_IDS: readonly BuiltInRoleId[] = [
  "superadmin",
  "staff-legacy",
  "race-coordinator",
  "finance",
  "scholarship-officer",
  "viewer",
];

/** The roles that exist but are assigned to nobody yet. */
export const UNASSIGNED_BUILT_IN_ROLE_IDS: readonly BuiltInRoleId[] = [
  "race-coordinator",
  "finance",
  "scholarship-officer",
  "viewer",
];

/** The legacy single-role field still carried on admins/{uid}. */
export type LegacyAdminRole = "staff" | "superadmin";

/**
 * Permission names by role id, for roles this module does not define.
 *
 * Spelled as an alias because the JSDoc type parser cannot read a generic
 * with a comma in it, and these functions are linted for valid JSDoc.
 */
export type CustomRolePermissions = ReadonlyMap<string, readonly string[]>;

/** What resolvePermissions reads off an admins/{uid} document. */
export interface AdminPermissionRecord {
  /** The legacy role field, kept for compatibility. */
  readonly role?: unknown;
  /** The role ids this account holds. */
  readonly roles?: unknown;
}

/**
 * Tells whether a value is a permission this catalogue defines.
 * @param {unknown} value The value to check.
 * @return {boolean} True when it names a catalogue permission.
 */
export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && PERMISSION_NAMES.has(value);
}

/**
 * Tells whether a value is one of the built-in role ids.
 * @param {unknown} value The value to check.
 * @return {boolean} True when this module defines a role by that id.
 */
export function isBuiltInRoleId(value: unknown): value is BuiltInRoleId {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(BUILT_IN_ROLES, value);
}

/**
 * Reads the role ids off an admin record, ignoring anything unusable.
 * @param {AdminPermissionRecord} record The admins/{uid} document data.
 * @return {string[]} The trimmed, non-empty role ids, in order.
 */
export function readRoleIds(record: AdminPermissionRecord): string[] {
  if (!Array.isArray(record.roles)) return [];
  const ids: string[] = [];
  for (const value of record.roles) {
    if (typeof value !== "string") continue;
    const id = value.trim();
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Resolves the permissions an admin record grants.
 *
 * The order of the rules is the whole of phase 1's compatibility promise:
 *
 * 1. A superadmin — by the legacy role field or by holding the superadmin
 *    role id — gets every permission. This is checked first so that an
 *    account which has not been migrated yet is unaffected.
 * 2. Otherwise, if the record carries role ids, the result is the union of
 *    their permissions. A built-in id is read from BUILT_IN_ROLES; any other
 *    id is looked up in customRoles, and an id in neither contributes nothing.
 * 3. Otherwise a legacy role of "staff" resolves to staff-legacy, so an
 *    account keeps working before the migration runs.
 * 4. Anything else — an unknown role, a missing role, an empty document —
 *    resolves to no permissions at all.
 * @param {AdminPermissionRecord} record The admins/{uid} document data.
 * @param {CustomRolePermissions} [customRoles] Permission names by role id,
 *   for roles that are not built in.
 * @return {ReadonlySet<Permission>} The permissions granted.
 */
export function resolvePermissions(
  record: AdminPermissionRecord,
  customRoles?: CustomRolePermissions,
): ReadonlySet<Permission> {
  const roleIds = readRoleIds(record);
  if (record.role === "superadmin" || roleIds.includes("superadmin")) {
    return new Set<Permission>(PERMISSIONS);
  }

  if (roleIds.length > 0) {
    const granted = new Set<Permission>();
    for (const roleId of roleIds) {
      const names = isBuiltInRoleId(roleId) ?
        BUILT_IN_ROLES[roleId].permissions :
        customRoles?.get(roleId) ?? [];
      for (const name of names) {
        if (isPermission(name)) granted.add(name);
      }
    }
    return granted;
  }

  if (record.role === "staff") {
    return new Set<Permission>(BUILT_IN_ROLES["staff-legacy"].permissions);
  }

  return new Set<Permission>();
}

/**
 * Which role ids in a record are not built in, so need a Firestore lookup.
 * @param {AdminPermissionRecord} record The admins/{uid} document data.
 * @return {string[]} The role ids to read from roles/{roleId}.
 */
export function customRoleIds(record: AdminPermissionRecord): string[] {
  if (record.role === "superadmin") return [];
  const roleIds = readRoleIds(record);
  if (roleIds.includes("superadmin")) return [];
  return roleIds.filter((id) => !isBuiltInRoleId(id));
}

/**
 * The permissions of a role as stored in a roles/{roleId} document.
 * @param {unknown} stored The document's permissions field.
 * @return {Permission[]} The recognized permission names.
 */
export function readRolePermissions(stored: unknown): Permission[] {
  if (!Array.isArray(stored)) return [];
  const names: Permission[] = [];
  for (const value of stored) {
    if (isPermission(value) && !names.includes(value)) names.push(value);
  }
  return names;
}

/*
 * Whether an account has anything to go to in Student Center.
 *
 * Student Center opens on a list, so holding a permission that acts on a
 * record without one that reads it leads to a screen with nothing on it.
 * These four are the entry points: the four record kinds with a list of their
 * own. documents.view is deliberately not among them, because a document is
 * reached through the scholar it belongs to, and settings.view is a tab
 * inside the app rather than a way into it.
 *
 * Typed as Permission, so a name that is not in the catalogue above is a
 * compile error rather than a link that quietly never appears.
 */
export const STUDENT_CENTER_ENTRY_PERMISSIONS: readonly Permission[] = [
  "applicants.view",
  "scholars.view",
  "beneficiaries.view",
  "resources.view",
];

/**
 * Whether these permissions reach any Student Center list.
 *
 * The one answer to "show the Student Center link" and "is it safe to send
 * this account there". Both apps ask it of the same list, so a role that
 * gains a Student Center list gains the link with it and nothing has to be
 * kept in step by hand.
 * @param {Iterable<string>} permissions The resolved permission names.
 * @return {boolean} True when at least one entry point is held.
 */
export function hasStudentCenterAccess(
  permissions: Iterable<string>,
): boolean {
  const held = permissions instanceof Set ?
    permissions :
    new Set<string>(permissions);
  return STUDENT_CENTER_ENTRY_PERMISSIONS.some((name) => held.has(name));
}

/**
 * The legacy role a migration should translate into role ids.
 * @param {unknown} role The admins/{uid} role field.
 * @return {BuiltInRoleId[]} The roles array to write, empty when unknown.
 */
export function rolesForLegacyRole(role: unknown): BuiltInRoleId[] {
  if (role === "superadmin") return ["superadmin"];
  if (role === "staff") return ["staff-legacy"];
  return [];
}
