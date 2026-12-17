export interface AdminTeamRow {
  id: string;
  displayName: string;
  email: string;
  role: "staff" | "superadmin";
}

/**
 * The email and name held by Firebase Auth for an admin account. Admin records
 * created outside the dashboard (for example by hand in the Firebase console)
 * often hold only a role, so Auth supplies what the document is missing.
 */
export interface AdminAuthDetails {
  email?: string | null;
  displayName?: string | null;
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
 * Maps an admin account document to the fields shown on the team list.
 * Only records whose role is not an admin role are skipped: a missing email or
 * name never hides a team member, because the account still has dashboard
 * access. The email and display name fall back to the Firebase Auth record,
 * and the display name falls back to the email when no name was saved.
 * @param {string} id The admin document id (Firebase Auth UID).
 * @param {Record<string, unknown> | undefined} data The admin document data.
 * @param {AdminAuthDetails | undefined} authDetails The Firebase Auth record's
 *   email and name, when it could be read.
 * @return {AdminTeamRow | null} The team row, or null when the record is not
 *   an administrator.
 */
export function toAdminTeamRow(
  id: string,
  data: Record<string, unknown> | undefined,
  authDetails?: AdminAuthDetails,
): AdminTeamRow | null {
  if (!data) return null;
  const role = data.role;
  if (role !== "staff" && role !== "superadmin") return null;
  const email = text(data.email) || text(authDetails?.email);
  const name = text(data.displayName) || text(authDetails?.displayName);
  return {id, displayName: name || email, email, role};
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
