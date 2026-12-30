/*
 * The browser's view of the permission catalogue.
 *
 * There is no second list. This re-exports functions/src/permissions.ts, which
 * is the canonical catalogue for both this dashboard and Student Center, so the
 * UI can never offer a control whose permission name the server does not know.
 * The file it points at is pure data and pure functions - no firebase-admin, no
 * Node - which is what makes importing it into the browser bundle safe.
 *
 * It reaches across into functions/ on purpose. The alternative, a copy kept in
 * step by hand, is the thing this is meant to prevent; and the direction is
 * forced, because the functions tsconfig sets rootDir to its own src and cannot
 * import out of it.
 *
 * Resolving a permission set in the browser only works for the built-in roles,
 * whose permissions live in code. A custom role's permissions live in
 * roles/{roleId}, which the Firestore rules do not let a browser read, so the
 * authoritative set comes from getAdminUserManagementAccessV2. The client-side
 * resolution below is the sign-in gate's own answer, not the dashboard's.
 *
 * permissionGroups is re-exported beside it: the Team & roles screen draws its
 * role lists and its checkbox groups from the same arrangement the server
 * describes a role with, so the two cannot end up grouping the catalogue
 * differently.
 */
export {
  BUILT_IN_ROLES,
  BUILT_IN_ROLE_IDS,
  PERMISSIONS,
  PERMISSION_CATALOGUE,
  SUPERADMIN_ONLY_PERMISSIONS,
  customRoleIds,
  isBuiltInRoleId,
  isPermission,
  readRoleIds,
  readRolePermissions,
  resolvePermissions,
  rolesForLegacyRole,
} from "../../functions/src/permissions";

export {
  PERMISSION_GROUPS,
  groupForPermission,
  groupGrantedPermissions,
  permissionSummary,
} from "../../functions/src/permissionGroups";

export type {
  GrantedGroup,
  PermissionGroup,
} from "../../functions/src/permissionGroups";

export type {
  AdminPermissionRecord,
  BuiltInRoleId,
  CustomRolePermissions,
  LegacyAdminRole,
  Permission,
  PermissionApp,
  PermissionEntry,
  RoleDefinition,
} from "../../functions/src/permissions";
