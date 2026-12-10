export interface AdminTeamRow {
  id: string;
  displayName: string;
  email: string;
  role: "staff" | "superadmin";
}

/**
 * Maps an admin account document to the fields shown on the team list.
 * Rows without an email or with an unknown role are skipped. The display
 * name falls back to the email when no name was saved.
 * @param {string} id The admin document id (Firebase Auth UID).
 * @param {Record<string, unknown> | undefined} data The admin document data.
 * @return {AdminTeamRow | null} The team row, or null when the record is not
 *   usable.
 */
export function toAdminTeamRow(
  id: string,
  data: Record<string, unknown> | undefined,
): AdminTeamRow | null {
  if (!data) return null;
  const role = data.role;
  if (role !== "staff" && role !== "superadmin") return null;
  const email = typeof data.email === "string" ? data.email.trim() : "";
  if (!email) return null;
  const name = typeof data.displayName === "string" ?
    data.displayName.trim() :
    "";
  return {id, displayName: name || email, email, role};
}

/**
 * Sorts team rows by display name, case-insensitively.
 * @param {AdminTeamRow[]} rows The rows to sort.
 * @return {AdminTeamRow[]} A new sorted array.
 */
export function sortAdminTeam(rows: AdminTeamRow[]): AdminTeamRow[] {
  return [...rows].sort((a, b) =>
    a.displayName.localeCompare(b.displayName, "en", {sensitivity: "base"}));
}
