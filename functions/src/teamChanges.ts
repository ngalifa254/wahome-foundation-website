/*
 * The rules about changing the team, with nothing in them that needs a
 * database.
 *
 * Three questions, each asked by one callable: may this person be added, may
 * this person's roles become these, and may this person be removed. The
 * answers are plain-language sentences rather than booleans, because every one
 * of them is shown to whoever tried.
 *
 * Two protections run through all three:
 *
 *   - Only someone holding team.manage_superadmins may give or take away the
 *     superadmin role. team.manage alone manages everyone else.
 *   - The last superadmin cannot be removed, and cannot be demoted, whether by
 *     somebody else or by themselves. There is no other way back into the
 *     dashboard if the last one goes: every path to team.manage runs through a
 *     role that only a superadmin can assign.
 *
 * Who counts as a superadmin is a question about resolution, not about the
 * roles array: an account whose legacy role field still reads "superadmin"
 * resolves to every permission even if its roles array says otherwise, exactly
 * as resolvePermissions has it. holdsSuperadmin is that rule, and the callables
 * write both fields together so the two can never drift apart again.
 */
import {readRoleIds, type AdminPermissionRecord} from "./permissions.js";

/** The most roles one member may hold at once. */
export const MAX_ROLES_PER_MEMBER = 10;

/**
 * Whether an admin record resolves to the superadmin role.
 *
 * The legacy field is checked first and wins, because resolvePermissions
 * checks it first and wins: an account carrying role "superadmin" holds every
 * permission no matter what its roles array says.
 * @param {AdminPermissionRecord} record The admins/{uid} document data.
 * @return {boolean} True when the account is a superadmin.
 */
export function holdsSuperadmin(record: AdminPermissionRecord): boolean {
  return record.role === "superadmin" ||
    readRoleIds(record).includes("superadmin");
}

/** The roles being asked for, and what the caller may ask for. */
export interface RoleAssignment {
  /** The role ids being assigned. */
  readonly roles: readonly string[];
  /** Every role id that exists: the built-ins plus the custom roles. */
  readonly knownRoleIds: readonly string[];
  /** Whether the caller holds team.manage_superadmins. */
  readonly actorMayManageSuperadmins: boolean;
}

/**
 * Explains why a set of roles may not be assigned, or null when it may.
 *
 * Shared by adding a member and changing one's roles, so the two cannot
 * disagree about what a valid assignment is.
 * @param {RoleAssignment} assignment The roles and the caller's standing.
 * @return {string | null} A plain-language reason, or null when allowed.
 */
export function roleAssignmentBlocker(
  assignment: RoleAssignment,
): string | null {
  const roles = assignment.roles;
  if (roles.length === 0) {
    return "Give this person at least one role.";
  }
  if (roles.length > MAX_ROLES_PER_MEMBER) {
    return `Nobody can hold more than ${MAX_ROLES_PER_MEMBER} roles at once.`;
  }
  const known = new Set(assignment.knownRoleIds);
  for (const roleId of roles) {
    if (!known.has(roleId)) {
      /*
       * Refused rather than ignored. A role id nobody recognizes grants
       * nothing, so accepting one would quietly produce a member who can see
       * the sign-in screen and nothing else.
       */
      return `"${roleId}" is not a role that exists.`;
    }
  }
  if (roles.includes("superadmin") && !assignment.actorMayManageSuperadmins) {
    return "Only someone who can manage superadmins may grant that role.";
  }
  return null;
}

/** Everything the rules need to know about a change to a member's roles. */
export interface MemberRoleChange extends RoleAssignment {
  /** The signed-in person making the change. */
  readonly actorUid: string;
  /** The member whose roles are changing. */
  readonly targetUid: string;
  /** Whether that member is a superadmin today. */
  readonly targetIsSuperadmin: boolean;
  /** Every superadmin on the team today, by uid. */
  readonly superadminUids: readonly string[];
}

/**
 * Explains why a member's roles may not change, or null when they may.
 * @param {MemberRoleChange} change The caller, the member and the new roles.
 * @return {string | null} A plain-language reason, or null when allowed.
 */
export function roleChangeBlocker(change: MemberRoleChange): string | null {
  const assignment = roleAssignmentBlocker(change);
  if (assignment) return assignment;

  const staysSuperadmin = change.roles.includes("superadmin");
  if (change.targetIsSuperadmin && !staysSuperadmin) {
    if (!change.actorMayManageSuperadmins) {
      return "Only someone who can manage superadmins may take that role away.";
    }
    const others = change.superadminUids.filter(
      (uid) => uid !== change.targetUid);
    if (others.length === 0) {
      return change.actorUid === change.targetUid ?
        "You are the last superadmin. Give someone else the role before " +
          "giving up your own." :
        "This is the last superadmin. Give someone else the role first.";
    }
  }
  return null;
}

/** Everything the rules need to know about removing a member. */
export interface MemberRemoval {
  /** The signed-in person making the change. */
  readonly actorUid: string;
  /** Whether the caller holds team.manage_superadmins. */
  readonly actorMayManageSuperadmins: boolean;
  /** The member being removed. */
  readonly targetUid: string;
  /** Whether that member is a superadmin. */
  readonly targetIsSuperadmin: boolean;
  /** Every superadmin on the team today, by uid. */
  readonly superadminUids: readonly string[];
}

/**
 * Explains why a member may not be removed, or null when they may.
 *
 * The first rule is the one the dashboard has always had: nobody removes their
 * own account, because the removal deletes the sign-in too and there would be
 * no way back.
 * @param {MemberRemoval} removal The caller, the member and the team's facts.
 * @return {string | null} A plain-language reason, or null when allowed.
 */
export function removalBlocker(removal: MemberRemoval): string | null {
  if (removal.actorUid === removal.targetUid) {
    return "You cannot remove your own account.";
  }
  if (removal.targetIsSuperadmin) {
    if (!removal.actorMayManageSuperadmins) {
      return "Only someone who can manage superadmins may remove a superadmin.";
    }
    const others = removal.superadminUids.filter(
      (uid) => uid !== removal.targetUid);
    if (others.length === 0) {
      return "The last superadmin cannot be removed.";
    }
  }
  return null;
}

/**
 * The legacy role field to store alongside a roles array.
 *
 * Every older reader - the Firestore rules, scholar-app, the team list before
 * this screen existed - consults role rather than roles, and
 * resolvePermissions still prefers it. Writing both together is what keeps
 * them from disagreeing: a member who is not a superadmin is stored as staff,
 * whatever their roles say, so that a demotion is a real demotion.
 * @param {string[]} roles The role ids being stored.
 * @return {string} "superadmin" or "staff".
 */
export function legacyRoleFor(roles: readonly string[]): string {
  return roles.includes("superadmin") ? "superadmin" : "staff";
}
