/*
 * The permission catalogue, arranged into the areas a person thinks in.
 *
 * permissions.ts is the list; this is how it reads on a screen. The Roles tab
 * shows a built-in role's powers grouped by these areas, and builds the
 * checkbox groups for a custom role from them, so a person choosing what a
 * role may do sees "Registrations", "Payments" and "Student Center · Scholars"
 * rather than sixty-three dotted names in one column.
 *
 * Every permission belongs to exactly one group, and the groups cover the
 * catalogue completely. permissionGroups.test.cjs asserts both, so adding a
 * permission without placing it fails the build rather than quietly dropping
 * it off the role editor - where its absence would be invisible, because an
 * unlisted permission simply cannot be ticked.
 *
 * Pure, like permissions.ts: the browser imports it through
 * src/lib/permissions.ts.
 */
import {
  PERMISSION_CATALOGUE,
  type Permission,
  type PermissionApp,
} from "./permissions.js";

/** One area of the product, and the permissions that act on it. */
export interface PermissionGroup {
  /** A stable id, for React keys and test names. */
  readonly id: string;
  /** What the area is called on screen. */
  readonly label: string;
  /** Which app enforces this group's permissions. */
  readonly app: PermissionApp;
  /** The permissions in the group, in catalogue order. */
  readonly permissions: readonly Permission[];
}

/**
 * Every area, in the order a role editor should show them.
 *
 * The website's areas come first and follow the dashboard's own navigation,
 * so the list reads in the order someone clicks through it. Student Center's
 * follow, and the team area - the only one both apps check - comes last,
 * because it is the one that governs this screen itself.
 */
export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    id: "registrations",
    label: "Registrations",
    app: "website",
    permissions: [
      "registrations.view",
      "registrations.totals.view",
      "registrations.cancel",
      "registrations.export",
      "registrations.groups.view",
      "registrations.groups.edit",
      "registrations.groups.cancel",
    ],
  },
  {
    id: "payments",
    label: "Payments",
    app: "website",
    permissions: [
      "payments.confirm",
      "payments.unconfirm",
      "payments.status.view",
      "payments.rail.switch",
      "payments.paypal.reconcile",
      "payments.paypal.configure",
    ],
  },
  {
    id: "donations",
    label: "Donations",
    app: "website",
    permissions: [
      "donations.view",
      "donations.attempts.view",
      "donations.confirm",
      "donations.unconfirm",
      "donations.hide",
      "donations.test.view",
      "donations.export",
    ],
  },
  {
    id: "sponsors",
    label: "Sponsors and enquiries",
    app: "website",
    permissions: [
      "sponsors.view",
      "sponsors.edit",
      "sponsors.confirm",
      "sponsors.delete",
      "sponsors.export",
      "sponsors.enquiries.view",
      "sponsors.enquiries.edit",
      "sponsors.enquiries.delete",
      "sponsors.enquiries.export",
    ],
  },
  {
    id: "reports",
    label: "Reports",
    app: "website",
    permissions: ["reports.donations.view"],
  },
  {
    /*
     * One permission, and every role holds it: it is the dashboard asking the
     * server who it is talking to. It is shown rather than hidden so that a
     * role's list is the whole truth about the role, with nothing granted
     * behind the editor's back.
     */
    id: "account",
    label: "Your own account",
    app: "website",
    permissions: ["admins.self.view"],
  },
  {
    id: "applicants",
    label: "Student Center · Applicants",
    app: "student-center",
    permissions: [
      "applicants.view",
      "applicants.create",
      "applicants.edit",
      "applicants.status",
      "applicants.delete",
      "applicants.purge",
      "applicants.promote",
    ],
  },
  {
    id: "scholars",
    label: "Student Center · Scholars",
    app: "student-center",
    permissions: [
      "scholars.view",
      "scholars.create",
      "scholars.edit",
      "scholars.archive",
      "scholars.delete",
    ],
  },
  {
    id: "beneficiaries",
    label: "Student Center · Past beneficiaries",
    app: "student-center",
    permissions: [
      "beneficiaries.view",
      "beneficiaries.create",
      "beneficiaries.edit",
      "beneficiaries.delete",
    ],
  },
  {
    id: "documents",
    label: "Student Center · Documents",
    app: "student-center",
    permissions: [
      "documents.view",
      "documents.upload",
      "documents.delete",
    ],
  },
  {
    id: "resources",
    label: "Student Center · Resources",
    app: "student-center",
    permissions: [
      "resources.view",
      "resources.edit",
      "resources.delete",
    ],
  },
  {
    id: "programme",
    label: "Student Center · Programme and scoring",
    app: "student-center",
    permissions: [
      "settings.view",
      "settings.edit",
      "scoring.edit",
      "scoring.recompute",
    ],
  },
  {
    id: "records",
    label: "Student Center · Records",
    app: "student-center",
    permissions: [
      "records.export",
      "records.bulk_edit",
      "records.bulk_delete",
    ],
  },
  {
    id: "team",
    label: "Team and roles",
    app: "both",
    permissions: [
      "team.view",
      "team.manage",
      "team.manage_superadmins",
    ],
  },
];

const GROUP_BY_PERMISSION: ReadonlyMap<string, PermissionGroup> = new Map(
  PERMISSION_GROUPS.flatMap((group) =>
    group.permissions.map((permission) => [permission, group] as const)),
);

const SUMMARY_BY_PERMISSION: ReadonlyMap<string, string> = new Map(
  PERMISSION_CATALOGUE.map((entry) => [entry.name, entry.summary]),
);

/**
 * The area a permission belongs to.
 * @param {string} permission The permission name.
 * @return {PermissionGroup | undefined} Its group, or undefined when the name
 *   is not in the catalogue.
 */
export function groupForPermission(
  permission: string,
): PermissionGroup | undefined {
  return GROUP_BY_PERMISSION.get(permission);
}

/**
 * What a permission lets someone do, in plain language.
 * @param {string} permission The permission name.
 * @return {string} The catalogue summary, or "" for an unknown name.
 */
export function permissionSummary(permission: string): string {
  return SUMMARY_BY_PERMISSION.get(permission) ?? "";
}

/** An area and the permissions of it that a role happens to hold. */
export interface GrantedGroup {
  readonly group: PermissionGroup;
  readonly permissions: readonly Permission[];
}

/**
 * Arranges a role's permissions by area, for showing what it may do.
 *
 * Groups the role holds nothing in are left out, so a Student Center role
 * reads as a Student Center role rather than as a page of empty headings. The
 * order is PERMISSION_GROUPS' order, not the order the names arrived in.
 * @param {string[]} permissions The permission names the role grants.
 * @return {GrantedGroup[]} The areas it reaches, each with its own names.
 */
export function groupGrantedPermissions(
  permissions: readonly string[],
): GrantedGroup[] {
  const held = new Set<string>(permissions);
  const granted: GrantedGroup[] = [];
  for (const group of PERMISSION_GROUPS) {
    const inGroup = group.permissions.filter((name) => held.has(name));
    if (inGroup.length > 0) granted.push({group, permissions: inGroup});
  }
  return granted;
}
