/*
 * Working out what the roles migration would do, without doing it.
 *
 * Kept apart from the script so the plan can be tested against a synthetic
 * team. The script reads Firestore and prints; everything that decides
 * anything is here, and none of it writes.
 */
import {
  readRoleIds,
  rolesForLegacyRole,
  type BuiltInRoleId,
} from "./permissions.js";

/** One admins/{uid} document, as the script reads it. */
export interface AdminRecordSummary {
  readonly id: string;
  readonly email?: unknown;
  readonly displayName?: unknown;
  readonly role?: unknown;
  readonly roles?: unknown;
}

/** What the migration would do to one record. */
export interface AdminRolePlanEntry {
  readonly id: string;
  /** The email, or the display name, or a note that the record has neither. */
  readonly label: string;
  /** The stored email, for the superadmin check to match against. */
  readonly email: string;
  /** The stored display name, for the same reason. */
  readonly displayName: string;
  readonly currentRole: unknown;
  readonly existingRoles: readonly string[];
  readonly wantedRoles: readonly BuiltInRoleId[];
  /**
   * change: the roles array would be written.
   * current: it already holds exactly the right ids.
   * unrecognized: the role field is neither "staff" nor "superadmin", so
   *   nothing is written and the account resolves to no permissions.
   */
  readonly status: "change" | "current" | "unrecognized";
}

/** The whole plan, grouped the way the dry run prints it. */
export interface AdminRolePlan {
  readonly entries: readonly AdminRolePlanEntry[];
  readonly superadmins: readonly AdminRolePlanEntry[];
  readonly staffLegacy: readonly AdminRolePlanEntry[];
  readonly unrecognized: readonly AdminRolePlanEntry[];
  readonly toChange: readonly AdminRolePlanEntry[];
}

/**
 * Reads a trimmed string field, or "" when it is not usable text.
 * @param {unknown} value The raw field value.
 * @return {string} The trimmed text.
 */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Works out what the migration would write, for every admin record.
 * @param {AdminRecordSummary[]} records The admins/{uid} documents.
 * @return {AdminRolePlan} The plan, grouped by the role each would get.
 */
export function planAdminRoleMigration(
  records: readonly AdminRecordSummary[],
): AdminRolePlan {
  const entries: AdminRolePlanEntry[] = records.map((record) => {
    const existingRoles = readRoleIds(record);
    const wantedRoles = rolesForLegacyRole(record.role);
    const email = text(record.email);
    const displayName = text(record.displayName);
    const label = email || displayName || "(no email or name on the record)";

    if (wantedRoles.length === 0) {
      return {
        id: record.id,
        label,
        email,
        displayName,
        currentRole: record.role,
        existingRoles,
        wantedRoles,
        status: "unrecognized" as const,
      };
    }

    const have = new Set(existingRoles);
    const current = existingRoles.length === wantedRoles.length &&
      wantedRoles.every((role) => have.has(role));
    return {
      id: record.id,
      label,
      email,
      displayName,
      currentRole: record.role,
      existingRoles,
      wantedRoles,
      status: current ? "current" as const : "change" as const,
    };
  });

  return {
    entries,
    superadmins: entries.filter(
      (entry) => entry.wantedRoles.includes("superadmin")),
    staffLegacy: entries.filter(
      (entry) => entry.wantedRoles.includes("staff-legacy")),
    unrecognized: entries.filter((entry) => entry.status === "unrecognized"),
    toChange: entries.filter((entry) => entry.status === "change"),
  };
}

/** How the resolved superadmins compare with the ones expected. */
export interface SuperadminCheck {
  /** Expected identities that matched exactly one record. */
  readonly matched: readonly string[];
  /** Expected identities that matched no record at all. */
  readonly missing: readonly string[];
  /** Records resolving to superadmin that no expected identity named. */
  readonly unexpected: readonly AdminRolePlanEntry[];
  /** True when every expectation held: this is what gates an --apply. */
  readonly ok: boolean;
}

/**
 * Checks the superadmins the data actually holds against the expected list.
 *
 * The expected identities are matched case-insensitively against each record's
 * email and display name, so a full email or a first name both work. This only
 * ever warns or stops the script: it grants nothing and revokes nothing, and
 * the migration never changes a role field on the strength of it.
 * @param {AdminRolePlan} plan The plan to check.
 * @param {string[]} expected The identities that should be superadmin.
 * @return {SuperadminCheck} What matched and what did not.
 */
export function checkExpectedSuperadmins(
  plan: AdminRolePlan,
  expected: readonly string[],
): SuperadminCheck {
  const needles = expected
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length > 0);

  const claimed = new Set<string>();
  const matched: string[] = [];
  const missing: string[] = [];

  for (const needle of needles) {
    const hits = plan.superadmins.filter((entry) => {
      const haystack =
        `${entry.email} ${entry.displayName} ${entry.id}`.toLowerCase();
      return haystack.includes(needle);
    });
    if (hits.length === 0) {
      missing.push(needle);
      continue;
    }
    matched.push(needle);
    for (const hit of hits) claimed.add(hit.id);
  }

  const unexpected = plan.superadmins.filter((entry) => !claimed.has(entry.id));
  return {
    matched,
    missing,
    unexpected,
    ok: missing.length === 0 && unexpected.length === 0,
  };
}
