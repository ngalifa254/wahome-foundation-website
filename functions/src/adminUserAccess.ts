export type AdminRole = "staff" | "superadmin";

export type AdminAccessRecord = {
  role?: unknown;
};

/**
 * Checks whether a recognized admin account can manage other admin accounts.
 * Both admin roles may manage the team. Only a superadmin can grant or remove
 * the superadmin role: canGrantAdminRole and adminRemovalBlocker enforce that.
 * @param {AdminAccessRecord} record Firestore admin document data.
 * @return {boolean} Whether the account can manage admin users.
 */
export function hasAdminUserManagementAccess(
  record: AdminAccessRecord,
): boolean {
  return record.role === "staff" || record.role === "superadmin";
}

/**
 * Checks whether the caller can grant the superadmin role.
 *
 * callerCanGrantSuperadmin lets a caller answer with a named permission
 * (admins.create.superadmin) rather than the legacy role field. Left out, the
 * legacy test applies, which is what the existing tests assert.
 * @param {unknown} callerRole The caller's Firestore admin role.
 * @param {unknown} requestedRole The role requested for a new account.
 * @param {boolean} [callerCanGrantSuperadmin] Whether the caller holds the
 *   permission to grant the superadmin role.
 * @return {boolean} Whether the role may be assigned by this caller.
 */
export function canGrantAdminRole(
  callerRole: unknown,
  requestedRole: unknown,
  callerCanGrantSuperadmin?: boolean,
): boolean {
  if (requestedRole !== "superadmin") return true;
  return callerCanGrantSuperadmin ?? callerRole === "superadmin";
}

export type AdminRemovalCheck = {
  callerUid: string;
  callerRole: unknown;
  callerCanManageUsers: boolean;
  targetUid: string;
  targetRole: unknown;
  superadminCount: number;
  /*
   * Whether the caller holds admins.remove.superadmin. Left out, the legacy
   * role field answers instead, so existing callers and tests are unaffected.
   */
  callerCanRemoveSuperadmin?: boolean;
};

/**
 * Explains why an admin account may not be removed, or returns null when the
 * removal is allowed. Admins cannot remove themselves, only a superadmin can
 * remove a superadmin, and the last superadmin can never be removed.
 * @param {AdminRemovalCheck} check The caller, target, and team facts.
 * @return {string | null} A plain-language reason, or null when allowed.
 */
export function adminRemovalBlocker(check: AdminRemovalCheck): string | null {
  if (!check.callerCanManageUsers) {
    return "You do not have permission to remove administrators.";
  }
  if (check.callerUid === check.targetUid) {
    return "You cannot remove your own account.";
  }
  if (check.targetRole === "superadmin") {
    const mayRemoveSuperadmin = check.callerCanRemoveSuperadmin ??
      check.callerRole === "superadmin";
    if (!mayRemoveSuperadmin) {
      return "Only a superadmin can remove another superadmin.";
    }
    if (check.superadminCount <= 1) {
      return "The last superadmin cannot be removed.";
    }
  }
  return null;
}
