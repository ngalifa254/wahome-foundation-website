/*
 * The one gate every admin callable goes through.
 *
 * Before this existed there were five guard helpers and six hand-inlined
 * copies of the same check, all asking "does admins/{uid} exist and is its
 * role staff or superadmin". They have been replaced by requirePermission,
 * which asks a named question instead — "may this account confirm a payment" —
 * and answers it from the shared catalogue in permissions.ts.
 *
 * Phase 1 keeps every answer the same. staff-legacy holds everything a staff
 * account already held, so each replaced call site refuses and allows exactly
 * who it refused and allowed before, with the same message.
 *
 * Cost: one admins/{uid} read per call, as before. The roles collection is
 * only read when an account carries a role id that is not built in, which no
 * account created by this repository does.
 */
import {HttpsError} from "firebase-functions/v2/https";
import type {Firestore} from "firebase-admin/firestore";
import {
  customRoleIds,
  readRoleIds,
  readRolePermissions,
  resolvePermissions,
  type AdminPermissionRecord,
  type LegacyAdminRole,
  type Permission,
} from "./permissions.js";


/** What one admins/{uid} document resolves to. */
export interface AdminAccess {
  /** The signed-in account's uid. */
  readonly uid: string;
  /** The legacy role field, or null when it holds neither known value. */
  readonly role: LegacyAdminRole | null;
  /** The role ids on the record. */
  readonly roles: readonly string[];
  /** Everything the account may do. */
  readonly permissions: ReadonlySet<Permission>;
}

/** The messages a refusal should carry, so each call site keeps its own. */
export interface PermissionMessages {
  /** Shown when nobody is signed in. */
  readonly signedOut?: string;
  /** Shown when the account lacks the permission. */
  readonly denied?: string;
}

const DEFAULT_SIGNED_OUT = "Sign in with an administrator account.";
const DEFAULT_DENIED = "This account is not an authorized administrator.";

/**
 * Loads an account's permissions from admins/{uid} and, if needed, roles.
 *
 * An account with no admin document, or one whose role and roles resolve to
 * nothing, comes back with an empty permission set rather than an error: it is
 * for the caller to decide whether that is a refusal or simply an answer.
 * @param {Firestore} db The Firestore instance.
 * @param {string} uid The Firebase Auth UID.
 * @return {Promise<AdminAccess>} The resolved access.
 */
export async function loadAdminAccess(
  db: Firestore,
  uid: string,
): Promise<AdminAccess> {
  const adminDoc = await db.doc(`admins/${uid}`).get();
  const data = (adminDoc.data() ?? {}) as AdminPermissionRecord;
  const role = data.role === "superadmin" || data.role === "staff" ?
    data.role :
    null;

  /*
   * Only a role id this repository does not define in code needs a read. A
   * roles/{roleId} document that is missing contributes nothing, which is the
   * same as an id nobody recognizes.
   */
  const pending = adminDoc.exists ? customRoleIds(data) : [];
  let customRoles: Map<string, readonly string[]> | undefined;
  if (pending.length > 0) {
    customRoles = new Map<string, readonly string[]>();
    const roleDocs = await db.getAll(
      ...pending.map((roleId) => db.doc(`roles/${roleId}`)),
    );
    for (const roleDoc of roleDocs) {
      if (!roleDoc.exists) continue;
      customRoles.set(
        roleDoc.id, readRolePermissions(roleDoc.data()?.permissions));
    }
  }

  return {
    uid,
    role,
    roles: adminDoc.exists ? readRoleIds(data) : [],
    permissions: adminDoc.exists ?
      resolvePermissions(data, customRoles) :
      new Set<Permission>(),
  };
}

/**
 * Tells whether an account holds a permission, without throwing.
 * @param {Firestore} db The Firestore instance.
 * @param {string | undefined} uid The Firebase Auth UID, if signed in.
 * @param {Permission} permission The permission to test.
 * @return {Promise<boolean>} True when the account holds it.
 */
export async function hasPermission(
  db: Firestore,
  uid: string | undefined,
  permission: Permission,
): Promise<boolean> {
  if (!uid) return false;
  const access = await loadAdminAccess(db, uid);
  return access.permissions.has(permission);
}

/**
 * Demands a permission, throwing the callable error the UI expects.
 *
 * Returns the caller's uid so a call site can stamp a record with who acted,
 * as requireRegistrationStaff and requireDonationStaff did before it.
 * @param {Firestore} db The Firestore instance.
 * @param {string | undefined} uid The Firebase Auth UID, if signed in.
 * @param {Permission} permission The permission to demand.
 * @param {PermissionMessages} [messages] The refusal wording for this action.
 * @return {Promise<string>} The caller's uid.
 */
export async function requirePermission(
  db: Firestore,
  uid: string | undefined,
  permission: Permission,
  messages?: PermissionMessages,
): Promise<string> {
  if (!uid) {
    throw new HttpsError(
      "unauthenticated", messages?.signedOut ?? DEFAULT_SIGNED_OUT);
  }
  const access = await loadAdminAccess(db, uid);
  if (!access.permissions.has(permission)) {
    throw new HttpsError(
      "permission-denied", messages?.denied ?? DEFAULT_DENIED);
  }
  return uid;
}

/**
 * Demands a permission and hands back the whole resolved access.
 *
 * For the call sites that need more than a yes: creating and removing admin
 * accounts has to know whether the caller may also act on a superadmin.
 * @param {Firestore} db The Firestore instance.
 * @param {string | undefined} uid The Firebase Auth UID, if signed in.
 * @param {Permission} permission The permission to demand.
 * @param {PermissionMessages} [messages] The refusal wording for this action.
 * @return {Promise<AdminAccess>} The resolved access.
 */
export async function requireAccess(
  db: Firestore,
  uid: string | undefined,
  permission: Permission,
  messages?: PermissionMessages,
): Promise<AdminAccess> {
  if (!uid) {
    throw new HttpsError(
      "unauthenticated", messages?.signedOut ?? DEFAULT_SIGNED_OUT);
  }
  const access = await loadAdminAccess(db, uid);
  if (!access.permissions.has(permission)) {
    throw new HttpsError(
      "permission-denied", messages?.denied ?? DEFAULT_DENIED);
  }
  return access;
}
