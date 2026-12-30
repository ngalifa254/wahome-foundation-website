/*
 * The Team & roles screen's calls to the server, and the shapes they return.
 *
 * Every one of these is checked again on the server. What the screen decides
 * from `may(...)` is only what to draw: a control the person cannot use is
 * worse than no control, because they find out by being refused.
 */
import {httpsCallable} from "firebase/functions";
import {functions} from "../../../lib/firebase";

/** One row of the Team tab. */
export interface TeamMember {
  id: string;
  displayName: string;
  email: string;
  /** The legacy field, written alongside roles. */
  role: "staff" | "superadmin";
  roles: string[];
  /** ISO 8601, or "" for an account that has never signed in. */
  lastSignInAt: string;
}

/** One role, built in or custom. */
export interface RoleSummary {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  builtIn: boolean;
  /** How many people held it when the list was loaded. */
  assignedCount: number;
}

/** One entry in the audit log. */
export interface AuditEntry {
  id: string;
  /** ISO 8601, or "" if the entry has not been given a timestamp yet. */
  at: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  targetType: string;
  targetId: string;
  targetLabel: string;
  summary: string;
  before: {roles?: string[]; permissions?: string[]} | null;
  after: {roles?: string[]; permissions?: string[]} | null;
}

/** What a role looks like on its way to the server. */
export interface CustomRoleDraft {
  /** Absent when creating; the existing id when editing. */
  id?: string;
  name: string;
  description: string;
  permissions: string[];
}

/**
 * Thrown when Firebase was never configured for this build.
 *
 * Every screen in the dashboard is unreachable without it, so this is a
 * developer's mistake rather than a state to design for - but it is better said
 * than left as "cannot read properties of null".
 */
const UNCONFIGURED = "The dashboard is not connected to Firebase.";

/**
 * Calls one admin callable.
 *
 * The error is handed back as it arrives, because the server's wording is the
 * whole point: "This is the last superadmin. Give someone else the role first."
 * is the sentence the person needs, and nothing here can improve on it.
 */
function call<Request, Response>(name: string) {
  return async (data: Request): Promise<Response> => {
    if (!functions) throw new Error(UNCONFIGURED);
    const callable = httpsCallable<Request, Response>(functions, name);
    const result = await callable(data);
    return result.data;
  };
}

export const listTeamMembers =
  call<void, {members: TeamMember[]}>("listTeamMembers");

export const listRoles = call<void, {roles: RoleSummary[]}>("listRoles");

export const listTeamAuditLog =
  call<{limit?: number}, {entries: AuditEntry[]}>("listTeamAuditLog");

export const addTeamMember = call<
  {displayName: string; email: string; roles: string[]},
  {uid: string; email: string; displayName: string; roles: string[]}
>("addTeamMember");

export const setTeamMemberRoles = call<
  {uid: string; roles: string[]},
  {uid: string; roles: string[]}
>("setTeamMemberRoles");

export const removeTeamMember =
  call<{uid: string}, {uid: string; email: string}>("removeTeamMember");

export const saveCustomRole = call<
  CustomRoleDraft,
  {id: string; name: string; created: boolean}
>("saveCustomRole");

export const deleteCustomRole =
  call<{id: string}, {id: string; name: string}>("deleteCustomRole");

/**
 * The message to show for a failed call.
 *
 * A callable error carries the server's sentence in `message`; anything else is
 * a network or client fault, and saying so is more use than repeating a stack.
 */
export function errorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) {
    // Firebase prefixes an internal error with its code; that is not a sentence
    // anyone should read.
    return /^internal$/i.test(cause.message) ? fallback : cause.message;
  }
  return fallback;
}

/** Names the roles a member holds, falling back to the id for a deleted one. */
export function roleLabels(
  roles: readonly string[],
  byId: ReadonlyMap<string, RoleSummary>,
): string[] {
  return roles.map((id) => byId.get(id)?.name ?? id);
}

/**
 * When somebody last signed in, in words.
 *
 * "Never" is the normal answer for an account that has been invited and has not
 * set a password yet, so it is said plainly rather than left as a dash.
 */
export function formatLastSignIn(value: string): string {
  if (!value) return "Never";
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return "Never";
  return when.toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  });
}

/** A full date and time, for the audit log. */
export function formatAuditTime(value: string): string {
  if (!value) return "—";
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return "—";
  return when.toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}
