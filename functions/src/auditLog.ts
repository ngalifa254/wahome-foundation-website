/*
 * The audit log entries for team and role changes.
 *
 * Every write the Team & roles screen makes is recorded in auditLog: who did
 * it, what they did, to whom, what the thing looked like before and after, and
 * when. This module builds the entry; the callable adds the timestamp and
 * writes it.
 *
 * The entry carries a finished sentence as well as the raw before and after.
 * That is on purpose. A role's display name can be changed or the role deleted
 * outright, and a member can be removed, so a log that only stored ids would
 * read as "changed cf9x2 from [a] to [b]" a month later. The sentence is
 * written when the change happens, with the names as they were at the time,
 * and is never recomputed. The raw fields are kept beside it for anyone who
 * needs to see exactly what moved.
 *
 * Pure: no Firestore, no timestamps. buildAuditEntry is deterministic, which
 * is what makes it testable.
 */

/** What happened. */
export type AuditAction =
  | "member.added"
  | "member.roles_changed"
  | "member.removed"
  | "role.created"
  | "role.updated"
  | "role.deleted";

/** The person who made the change. */
export interface AuditActor {
  readonly uid: string;
  readonly email: string;
  readonly name: string;
}

/** What the change was made to. */
export interface AuditTarget {
  readonly type: "member" | "role";
  /** A member's uid, or a role's id. */
  readonly id: string;
  /** How the thing was named at the time: a person's name, a role's name. */
  readonly label: string;
}

/** A snapshot of the thing, before or after the change. */
export interface AuditState {
  /** A member's role ids. */
  readonly roles?: readonly string[];
  /** A role's display name. */
  readonly name?: string;
  /** A role's description. */
  readonly description?: string;
  /** A role's permission names. */
  readonly permissions?: readonly string[];
}

/** A change to record. */
export interface AuditEntryInput {
  readonly action: AuditAction;
  readonly actor: AuditActor;
  readonly target: AuditTarget;
  /** What it looked like before, or null when it did not exist. */
  readonly before?: AuditState | null;
  /** What it looks like now, or null when it no longer exists. */
  readonly after?: AuditState | null;
}

/** An entry ready to write, apart from its timestamp. */
export interface AuditEntry {
  readonly action: AuditAction;
  readonly actorUid: string;
  readonly actorEmail: string;
  readonly actorName: string;
  readonly targetType: "member" | "role";
  readonly targetId: string;
  readonly targetLabel: string;
  readonly before: AuditState | null;
  readonly after: AuditState | null;
  /** The change in one sentence, written now and never recomputed. */
  readonly summary: string;
}

/** Display names by role id, for writing a readable sentence. */
export type RoleNames = ReadonlyMap<string, string>;

/**
 * How to refer to the person who made the change.
 * @param {AuditActor} actor The person.
 * @return {string} Their name, else their email, else their uid.
 */
function actorLabel(actor: AuditActor): string {
  return actor.name.trim() || actor.email.trim() || actor.uid;
}

/**
 * Names a list of roles the way a sentence would: "A, B and C".
 * @param {string[]} roles The role ids.
 * @param {RoleNames} names Display names by role id.
 * @return {string} The joined names, or "no roles" when the list is empty.
 */
export function describeRoles(
  roles: readonly string[],
  names: RoleNames,
): string {
  const labels = roles.map((id) => names.get(id) ?? id);
  if (labels.length === 0) return "no roles";
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** What a change added and took away. */
export interface PermissionDiff {
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/**
 * What changed between two permission lists.
 * @param {string[]} before The permissions before.
 * @param {string[]} after The permissions after.
 * @return {PermissionDiff} The names added and the names removed.
 */
export function diffPermissions(
  before: readonly string[],
  after: readonly string[],
): PermissionDiff {
  const had = new Set(before);
  const has = new Set(after);
  return {
    added: after.filter((name) => !had.has(name)),
    removed: before.filter((name) => !has.has(name)),
  };
}

/**
 * Counts a thing, with its plural: "1 permission", "3 permissions".
 * @param {number} count How many.
 * @param {string} noun The singular noun.
 * @return {string} The counted phrase.
 */
function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Describes a change to a role's definition.
 * @param {AuditState} before What the role was.
 * @param {AuditState} after What the role is.
 * @return {string[]} One clause per thing that changed.
 */
function roleUpdateClauses(
  before: AuditState,
  after: AuditState,
): string[] {
  const clauses: string[] = [];
  if (before.name !== undefined && after.name !== undefined &&
      before.name !== after.name) {
    clauses.push(`renamed it to ${after.name}`);
  }
  if (before.description !== after.description) {
    clauses.push("changed its description");
  }
  const diff = diffPermissions(
    before.permissions ?? [], after.permissions ?? []);
  if (diff.added.length > 0) {
    clauses.push(`added ${counted(diff.added.length, "permission")}`);
  }
  if (diff.removed.length > 0) {
    clauses.push(`removed ${counted(diff.removed.length, "permission")}`);
  }
  return clauses;
}

/**
 * Joins clauses into one sentence fragment: "a, b and c".
 * @param {string[]} clauses The fragments.
 * @return {string} The joined text.
 */
function joinClauses(clauses: readonly string[]): string {
  if (clauses.length === 1) return clauses[0];
  const last = clauses[clauses.length - 1];
  return `${clauses.slice(0, -1).join(", ")} and ${last}`;
}

/**
 * Writes the one-sentence summary stored on an entry.
 * @param {AuditEntryInput} input The change.
 * @param {RoleNames} roleNames Display names by role id.
 * @return {string} The sentence.
 */
export function summarizeChange(
  input: AuditEntryInput,
  roleNames: RoleNames,
): string {
  const who = actorLabel(input.actor);
  const target = input.target.label || input.target.id;
  switch (input.action) {
  case "member.added":
    return `${who} added ${target} to the team as ` +
        `${describeRoles(input.after?.roles ?? [], roleNames)}.`;
  case "member.roles_changed":
    return `${who} changed ${target}'s roles from ` +
        `${describeRoles(input.before?.roles ?? [], roleNames)} to ` +
        `${describeRoles(input.after?.roles ?? [], roleNames)}.`;
  case "member.removed":
    return `${who} removed ${target} from the team, giving up ` +
        `${describeRoles(input.before?.roles ?? [], roleNames)}.`;
  case "role.created":
    return `${who} created the role ${target} with ` +
        `${counted((input.after?.permissions ?? []).length, "permission")}.`;
  case "role.updated": {
    const clauses = roleUpdateClauses(
      input.before ?? {}, input.after ?? {});
    if (clauses.length === 0) {
      return `${who} saved the role ${target} without changing it.`;
    }
    return `${who} edited the role ${target}: ${joinClauses(clauses)}.`;
  }
  case "role.deleted":
    return `${who} deleted the role ${target}, which granted ` +
        `${counted((input.before?.permissions ?? []).length, "permission")}.`;
  }
}

/**
 * Builds the audit entry for a change, apart from its timestamp.
 * @param {AuditEntryInput} input The change.
 * @param {RoleNames} roleNames Display names by role id, for the sentence.
 * @return {AuditEntry} The entry to write.
 */
export function buildAuditEntry(
  input: AuditEntryInput,
  roleNames: RoleNames,
): AuditEntry {
  return {
    action: input.action,
    actorUid: input.actor.uid,
    actorEmail: input.actor.email,
    actorName: input.actor.name,
    targetType: input.target.type,
    targetId: input.target.id,
    targetLabel: input.target.label,
    before: input.before ?? null,
    after: input.after ?? null,
    summary: summarizeChange(input, roleNames),
  };
}
