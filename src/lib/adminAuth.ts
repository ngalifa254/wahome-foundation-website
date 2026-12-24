import { signInWithEmailAndPassword, signOut, onAuthStateChanged, User } from "firebase/auth";
import { getFirestore, doc, getDoc } from "firebase/firestore";
import { auth, firebaseApp } from "./firebase";

export { auth };
export { onAuthStateChanged, signInWithEmailAndPassword };

// The public site can render without Firebase config (for example, in an
// unconfigured Pages preview). Firebase-backed actions stay unavailable then.
export const db = firebaseApp ? getFirestore(firebaseApp) : null;

export interface AdminUser {
  uid: string;
  email: string;
  role: "superadmin" | "staff";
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
 */
export async function verifyAdminRole(user: User): Promise<AdminRoleResult> {
  if (!db) return { status: "unavailable" };
  try {
    const adminDoc = await getDoc(doc(db, "admins", user.uid));
    if (!adminDoc.exists()) return { status: "not-admin" };
    const data = adminDoc.data();
    return {
      status: "admin",
      admin: {
        uid: user.uid,
        email: user.email || "",
        role: data.role === "superadmin" ? "superadmin" : "staff",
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
