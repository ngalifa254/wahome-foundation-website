export type AdminRole = "staff" | "superadmin";

export type AdminAccessRecord = {
  role?: unknown;
  canManageUsers?: unknown;
};

/**
 * Checks whether a recognized admin account can manage other admin accounts.
 * @param {AdminAccessRecord} record Firestore admin document data.
 * @return {boolean} Whether the account can manage admin users.
 */
export function hasAdminUserManagementAccess(
  record: AdminAccessRecord,
): boolean {
  const isAdminRole = record.role === "staff" || record.role === "superadmin";
  return isAdminRole && (
    record.canManageUsers === true || record.role === "superadmin"
  );
}

/**
 * Checks whether the caller can grant the superadmin role.
 * @param {unknown} callerRole The caller's Firestore admin role.
 * @param {unknown} requestedRole The role requested for a new account.
 * @return {boolean} Whether the role may be assigned by this caller.
 */
export function canGrantAdminRole(
  callerRole: unknown,
  requestedRole: unknown,
): boolean {
  return requestedRole !== "superadmin" ||
    callerRole === "superadmin";
}
