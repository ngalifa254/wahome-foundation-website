/*
 * Working out what the roles migration would do, without doing it.
 *
 * Kept apart from the script so the plan can be tested against a synthetic
 * team. The script reads Firestore and Firebase Auth and prints; everything
 * that decides anything is here, and none of it writes.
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

/** What Firebase Auth holds for an account, when it could be read. */
export interface AuthDetails {
  readonly email?: string | null;
  readonly displayName?: string | null;
}

/** Firebase Auth details by uid. */
export type AuthDetailsByUid = ReadonlyMap<string, AuthDetails>;

/** Fields the migration would copy from Firebase Auth onto the record. */
export interface AdminRecordFills {
  readonly email?: string;
  readonly displayName?: string;
}

/** What the migration would do to one record. */
export interface AdminRolePlanEntry {
  readonly id: string;
  /**
   * The best name for this account: its stored email, else its stored display
   * name, else whichever of those Firebase Auth knows. An admin record created
   * by hand in the console often holds only a role, which is why Auth is
   * consulted at all.
   */
  readonly label: string;
  /** The email stored on the record now, or "". */
  readonly email: string;
  /** The display name stored on the record now, or "". */
  readonly displayName: string;
  readonly currentRole: unknown;
  readonly existingRoles: readonly string[];
  readonly wantedRoles: readonly BuiltInRoleId[];
  /**
   * The fields Firebase Auth could fill in, limited to the ones the record is
   * missing. Empty when the record is complete, when Auth knows nothing, or
   * when the record's role is unrecognized - those are left strictly alone.
   */
  readonly fills: AdminRecordFills;
  /** Whether the roles array alone needs writing. */
  readonly rolesStatus: "change" | "current" | "unrecognized";
  /**
   * change: something would be written - the roles array, a filled-in field,
   *   or both.
   * current: the record is already as the migration would leave it.
   * unrecognized: the role field is neither "staff" nor "superadmin", so
   *   nothing is written at all and the account resolves to no permissions.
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
  /** The entries that would have a field copied from Firebase Auth. */
  readonly toFill: readonly AdminRolePlanEntry[];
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
 * The exact fields the migration would write to one record.
 * @param {AdminRolePlanEntry} entry The plan entry.
 * @return {Record<string, unknown> | null} The update, or null for no write.
 */
export function migrationUpdateFor(
  entry: AdminRolePlanEntry,
): Record<string, unknown> | null {
  if (entry.status !== "change") return null;
  const update: Record<string, unknown> = {};
  if (entry.rolesStatus === "change") update.roles = [...entry.wantedRoles];
  if (entry.fills.email !== undefined) update.email = entry.fills.email;
  if (entry.fills.displayName !== undefined) {
    update.displayName = entry.fills.displayName;
  }
  return Object.keys(update).length > 0 ? update : null;
}

/**
 * Works out what the migration would write, for every admin record.
 * @param {AdminRecordSummary[]} records The admins/{uid} documents.
 * @param {AuthDetailsByUid} [authDetails] What Firebase Auth holds, by uid.
 * @return {AdminRolePlan} The plan, grouped by the role each would get.
 */
export function planAdminRoleMigration(
  records: readonly AdminRecordSummary[],
  authDetails?: AuthDetailsByUid,
): AdminRolePlan {
  const entries: AdminRolePlanEntry[] = records.map((record) => {
    const existingRoles = readRoleIds(record);
    const wantedRoles = rolesForLegacyRole(record.role);
    const email = text(record.email);
    const displayName = text(record.displayName);

    const auth = authDetails?.get(record.id);
    const authEmail = text(auth?.email);
    const authDisplayName = text(auth?.displayName);
    const label = email || displayName || authEmail || authDisplayName ||
      "(no email or name, in Firestore or Firebase Auth)";

    if (wantedRoles.length === 0) {
      /*
       * A role the catalogue does not know. Nothing is written to it - not the
       * roles array, and not a filled-in email either. "Left untouched" is a
       * simpler promise to keep than one with exceptions, and an account that
       * resolves to no permissions is not one to be tidying up in passing.
       */
      return {
        id: record.id,
        label,
        email,
        displayName,
        currentRole: record.role,
        existingRoles,
        wantedRoles,
        fills: {},
        rolesStatus: "unrecognized" as const,
        status: "unrecognized" as const,
      };
    }

    // Only ever fills a gap: a stored value is never overwritten from Auth.
    const fills: AdminRecordFills = {
      ...(!email && authEmail ? {email: authEmail} : {}),
      ...(!displayName && authDisplayName ?
        {displayName: authDisplayName} :
        {}),
    };

    const have = new Set(existingRoles);
    const rolesCurrent = existingRoles.length === wantedRoles.length &&
      wantedRoles.every((role) => have.has(role));
    const rolesStatus = rolesCurrent ? "current" as const : "change" as const;
    const needsFill = Object.keys(fills).length > 0;

    return {
      id: record.id,
      label,
      email,
      displayName,
      currentRole: record.role,
      existingRoles,
      wantedRoles,
      fills,
      rolesStatus,
      status: rolesStatus === "change" || needsFill ?
        "change" as const :
        "current" as const,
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
    toFill: entries.filter((entry) => Object.keys(entry.fills).length > 0),
  };
}

/** An account that is expected to hold the superadmin role. */
export interface ExpectedSuperadmin {
  /** The Firebase Auth UID. This is what is matched; nothing else is. */
  readonly uid: string;
  /** Who that uid is, for the script's output. Never matched against. */
  readonly label: string;
}

/** An expected superadmin that is not one. */
export interface MissingSuperadmin {
  readonly expected: ExpectedSuperadmin;
  /**
   * absent: no admins/{uid} document with that uid at all.
   * other-role: the document exists but its role is not superadmin.
   */
  readonly present: "absent" | "other-role";
  /** The role the record does hold, when it exists. */
  readonly actualRole?: unknown;
}

/** How the resolved superadmins compare with the ones expected. */
export interface SuperadminCheck {
  readonly matched: readonly ExpectedSuperadmin[];
  readonly missing: readonly MissingSuperadmin[];
  /** Records holding superadmin that the expected list does not name. */
  readonly unexpected: readonly AdminRolePlanEntry[];
  /** True when every expectation held: this is what gates an --apply. */
  readonly ok: boolean;
}

/**
 * Checks the superadmins the data actually holds against the expected list.
 *
 * Matched on uid, exactly. An email or a name would be the wrong key: one of
 * these records carries no email at all, emails change, and a substring match
 * on a name is a guess. The uid is the admins/{uid} document id and the
 * Firebase Auth uid both, and it never changes.
 *
 * This only ever reports. It grants nothing, revokes nothing, and the
 * migration never changes a role field on the strength of it.
 * @param {AdminRolePlan} plan The plan to check.
 * @param {ExpectedSuperadmin[]} expected The accounts that should hold it.
 * @return {SuperadminCheck} What matched and what did not.
 */
export function checkExpectedSuperadmins(
  plan: AdminRolePlan,
  expected: readonly ExpectedSuperadmin[],
): SuperadminCheck {
  const superadminIds = new Set(plan.superadmins.map((entry) => entry.id));
  const expectedIds = new Set(expected.map((item) => item.uid));

  const matched: ExpectedSuperadmin[] = [];
  const missing: MissingSuperadmin[] = [];

  for (const item of expected) {
    if (superadminIds.has(item.uid)) {
      matched.push(item);
      continue;
    }
    const record = plan.entries.find((entry) => entry.id === item.uid);
    missing.push({
      expected: item,
      present: record ? "other-role" : "absent",
      ...(record ? {actualRole: record.currentRole} : {}),
    });
  }

  const unexpected = plan.superadmins.filter(
    (entry) => !expectedIds.has(entry.id));

  return {
    matched,
    missing,
    unexpected,
    ok: missing.length === 0 && unexpected.length === 0,
  };
}
