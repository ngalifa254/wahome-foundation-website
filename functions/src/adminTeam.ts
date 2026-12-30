/*
 * One row of the Team tab.
 *
 * The Firestore document is the record of who is on the team; Firebase Auth
 * holds the email, the name and the last sign-in. Neither alone is enough, so
 * a row is the two of them joined, with the document winning wherever it has
 * an answer.
 */
import {readRoleIds, type AdminPermissionRecord} from "./permissions.js";

export interface AdminTeamRow {
  id: string;
  displayName: string;
  email: string;
  /** The legacy single-role field, still written beside roles. */
  role: "staff" | "superadmin";
  /** The role ids this member holds. */
  roles: string[];
  /**
   * When they last signed in, as an ISO 8601 string, or "" when Firebase Auth
   * has no record of it - which is the normal state of an account that was
   * invited and has not set a password yet.
   */
  lastSignInAt: string;
}

/**
 * The email, name and last sign-in Firebase Auth holds for an admin account.
 * Admin records created outside the dashboard (for example by hand in the
 * Firebase console) often hold only a role, so Auth supplies what the document
 * is missing.
 */
export interface AdminAuthDetails {
  email?: string | null;
  displayName?: string | null;
  /** RFC 1123 or ISO 8601, as the Auth SDK gives it. */
  lastSignInTime?: string | null;
}

/**
 * Reads a trimmed string field, or "" when the value is not usable text.
 * @param {unknown} value The raw field value.
 * @return {string} The trimmed text, or an empty string.
 */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Normalizes Firebase Auth's last sign-in time to ISO 8601, or "".
 *
 * The Auth SDK returns an RFC 1123 string ("Mon, 29 Dec 2025 06:11:04 GMT"),
 * which sorts as text in the wrong order and reads differently in every
 * browser. An unparseable value becomes "" rather than "Invalid Date".
 * @param {string | null | undefined} value The Auth metadata value.
 * @return {string} An ISO 8601 timestamp, or "".
 */
export function toIsoSignInTime(value: string | null | undefined): string {
  if (typeof value !== "string" || value.trim() === "") return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

/**
 * Maps an admin account document to the fields shown on the Team tab.
 *
 * A record counts as a team member when it carries a known legacy role or any
 * role id at all. A missing email or name never hides someone, because the
 * account still has dashboard access: the email and display name fall back to
 * the Firebase Auth record, and the display name falls back to the email when
 * no name was saved anywhere.
 * @param {string} id The admin document id (Firebase Auth UID).
 * @param {Record<string, unknown> | undefined} data The admin document data.
 * @param {AdminAuthDetails | undefined} authDetails The Firebase Auth record,
 *   when it could be read.
 * @return {AdminTeamRow | null} The team row, or null when the record is not
 *   an administrator.
 */
export function toAdminTeamRow(
  id: string,
  data: Record<string, unknown> | undefined,
  authDetails?: AdminAuthDetails,
): AdminTeamRow | null {
  if (!data) return null;
  const roles = readRoleIds(data as AdminPermissionRecord);
  const stored = data.role;
  const isKnownRole = stored === "staff" || stored === "superadmin";
  if (!isKnownRole && roles.length === 0) return null;
  /*
   * roles decides, because it is what resolution prefers, and a record holding
   * only roles has no legacy field to read. An account still carrying
   * role "superadmin" resolves to superadmin whatever its roles say, so that
   * reading wins over the array - the same order resolvePermissions uses.
   */
  const role = stored === "superadmin" || roles.includes("superadmin") ?
    "superadmin" as const :
    "staff" as const;
  const email = text(data.email) || text(authDetails?.email);
  const name = text(data.displayName) || text(authDetails?.displayName);
  return {
    id,
    displayName: name || email,
    email,
    role,
    roles,
    lastSignInAt: toIsoSignInTime(authDetails?.lastSignInTime),
  };
}

/**
 * Sorts team rows by display name, case-insensitively. Rows with neither a
 * name nor an email sort last so the named members stay at the top.
 * @param {AdminTeamRow[]} rows The rows to sort.
 * @return {AdminTeamRow[]} A new sorted array.
 */
export function sortAdminTeam(rows: AdminTeamRow[]): AdminTeamRow[] {
  return [...rows].sort((a, b) => {
    if (!a.displayName !== !b.displayName) return a.displayName ? -1 : 1;
    return a.displayName.localeCompare(
      b.displayName, "en", {sensitivity: "base"});
  });
}
