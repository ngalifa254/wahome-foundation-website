import { signInWithEmailAndPassword, signOut, onAuthStateChanged, User } from "firebase/auth";
import { getFirestore, doc, getDoc } from "firebase/firestore";
import { auth, firebaseApp } from "./firebase";
import { resolvePermissions, type LegacyAdminRole, type Permission } from "./permissions";

export { auth };
export { onAuthStateChanged, signInWithEmailAndPassword };

// The public site can render without Firebase config (for example, in an
// unconfigured Pages preview). Firebase-backed actions stay unavailable then.
export const db = firebaseApp ? getFirestore(firebaseApp) : null;

export interface AdminUser {
  uid: string;
  email: string;
  /**
   * The legacy role field as it is actually stored, or null when it holds
   * neither known value. It is no longer flattened to "staff": a document
   * saying `role: "viewer"` is not a staff member, and claiming it is was how
   * an unknown role used to be handed the whole staff UI.
   */
  role: LegacyAdminRole | null;
  /** The role ids on the record. */
  roles: string[];
  /** What this account may do, resolved from the shared catalogue. */
  permissions: ReadonlySet<Permission>;
}

/**
 * Three outcomes, not two. "This account has no admin access" and "the check
 * could not be run" are different facts and the gate tells the user which it
 * hit: collapsing them to null, as this used to, means a Firestore outage
 * accuses a real administrator of not being one.
 */
export type AdminRoleResult =
  | { status: "admin"; admin: AdminUser }
  | { status: "not-admin" }
  | { status: "unavailable" };

/**
 * Reads admins/{uid}. The Firestore rules let any signed-in user read their
 * own document and no other, so a non-admin gets a clean "does not exist"
 * rather than a permission error - absence is a real answer here.
 *
 * The role is resolved into a permission set rather than coerced. This used to
 * read `data.role === "superadmin" ? "superadmin" : "staff"`, which meant a
 * document holding `role: "viewer"`, or no role at all, passed the gate as
 * staff and rendered the entire dashboard - every call behind it then failing
 * permission-denied. An account that resolves to nothing is now simply not an
 * admin, which is what it has always been to the server.
 *
 * Only the built-in roles resolve here, because a custom role's permissions
 * live in roles/{roleId} and the rules do not let a browser read it. That is
 * deliberate: this answers "may this person open the dashboard at all", and
 * the dashboard then asks the server for the authoritative set. Nothing is
 * ever authorized by this function alone.
 */
export async function verifyAdminRole(user: User): Promise<AdminRoleResult> {
  if (!db) return { status: "unavailable" };
  try {
    const adminDoc = await getDoc(doc(db, "admins", user.uid));
    if (!adminDoc.exists()) return { status: "not-admin" };
    const data = adminDoc.data();
    const permissions = resolvePermissions(data);
    if (permissions.size === 0) return { status: "not-admin" };
    const roles = Array.isArray(data.roles)
      ? data.roles.filter((role: unknown): role is string => typeof role === "string")
      : [];
    return {
      status: "admin",
      admin: {
        uid: user.uid,
        email: user.email || "",
        role: data.role === "superadmin" || data.role === "staff" ? data.role : null,
        roles,
        permissions,
      },
    };
  } catch (error) {
    console.error("Could not read the admin role document:", error);
    return { status: "unavailable" };
  }
}

// Added function required by App.tsx
export async function signOutAdmin(): Promise<void> {
  if (!auth) throw new Error("Firebase Auth is not configured for this deployment.");
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Error signing out admin:", error);
    throw error;
  }
}
