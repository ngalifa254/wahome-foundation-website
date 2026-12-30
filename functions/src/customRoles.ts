/*
 * Custom roles: turning what someone typed into a roles/{roleId} document.
 *
 * A built-in role is defined in code and cannot be edited. Everything else is
 * a custom role, created on the Roles tab, and this module is the gate between
 * the form and Firestore: it decides the document id, checks the name, the
 * description and every permission ticked, and refuses anything that would
 * collide with a built-in role or escape its own document path.
 *
 * Two rules here are about privilege rather than about validity:
 *
 *   - A role may not grant team.manage_superadmins unless the person writing
 *     it holds team.manage_superadmins. Without that, anyone who can create a
 *     role could write themselves one that grants the superadmin role and
 *     assign it to themselves. team.manage is not restricted the same way,
 *     because holding it already means holding the role editor.
 *   - A role must grant something. An empty role is not a mistake Firestore
 *     would catch, but a member holding only empty roles resolves to no
 *     permissions and is signed straight back out, which looks like a bug.
 *
 * Pure: no Firestore, no HttpsError. The callable turns a refusal into the
 * error, and checks the things only the database knows - that the id is free,
 * and that a role being deleted is assigned to nobody.
 */
import {
  isBuiltInRoleId,
  isPermission,
  PERMISSIONS,
  type Permission,
} from "./permissions.js";

/** The longest a role's display name may be. */
export const MAX_ROLE_NAME_LENGTH = 60;

/** The longest a role's description may be. */
export const MAX_ROLE_DESCRIPTION_LENGTH = 300;

/** The longest a generated or supplied role id may be. */
export const MAX_ROLE_ID_LENGTH = 40;

/*
 * Firestore rejects "." and ".." as document ids and treats "/" as a path
 * separator, and an id beginning "__" is reserved. safeRoleId can produce
 * none of these, but an id that arrives from a client is checked against them
 * anyway, because an edit or a delete takes the id rather than the name.
 */
const ROLE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Turns a role's name into a document id: lowercase, hyphen-separated.
 *
 * "Race coordinator (2026)" becomes "race-coordinator-2026". Anything that is
 * not a letter or a digit becomes a separator, runs of separators collapse,
 * and the result is cut to MAX_ROLE_ID_LENGTH on a hyphen boundary so an id is
 * never left ending in one.
 * @param {string} name The role's display name.
 * @return {string} A safe document id, or "" when the name has nothing usable.
 */
export function safeRoleId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= MAX_ROLE_ID_LENGTH) return slug;
  return slug.slice(0, MAX_ROLE_ID_LENGTH).replace(/-+$/g, "");
}

/**
 * Explains why a role id may not be used, or returns null when it is fine.
 *
 * Both halves matter: the id has to be safe as a document path, and it must
 * not name a role this repository defines in code, because resolution prefers
 * the code definition and a Firestore document by the same id would be read by
 * the Roles tab while being ignored by every permission check.
 * @param {unknown} value The id to check.
 * @return {string | null} A plain-language reason, or null when allowed.
 */
export function roleIdBlocker(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return "Choose a role.";
  }
  const id = value.trim();
  if (id.length > MAX_ROLE_ID_LENGTH) {
    return `A role id cannot be longer than ${MAX_ROLE_ID_LENGTH} characters.`;
  }
  if (!ROLE_ID_PATTERN.test(id)) {
    return "A role id may use only lowercase letters, numbers and hyphens.";
  }
  if (isBuiltInRoleId(id)) {
    return `"${id}" is a built-in role and cannot be edited or replaced.`;
  }
  return null;
}

/** A custom role as it arrives from the Roles tab. */
export interface CustomRoleInput {
  /** The id of the role being edited, absent when creating one. */
  readonly id?: unknown;
  readonly name?: unknown;
  readonly description?: unknown;
  readonly permissions?: unknown;
}

/** What the caller is allowed to put in a role. */
export interface CustomRoleLimits {
  /** Whether the person holds team.manage_superadmins. */
  readonly actorMayManageSuperadmins: boolean;
}

/** A validated custom role, ready to write to roles/{roleId}. */
export interface CustomRoleDraft {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly Permission[];
}

/** Either a role to write, or the reason it was refused. */
export type CustomRoleResult =
  | {readonly ok: true; readonly role: CustomRoleDraft}
  | {readonly ok: false; readonly message: string};

/**
 * Reads a trimmed string, or "" when the value is not usable text.
 * @param {unknown} value The raw value.
 * @return {string} The trimmed text.
 */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Checks a custom role and returns the document to write, or a refusal.
 *
 * The permissions come back in catalogue order rather than the order they were
 * ticked, so that two roles granting the same powers hold the same array and a
 * diff in the audit log shows a real change rather than a reordering.
 * @param {CustomRoleInput} input The role as the client sent it.
 * @param {CustomRoleLimits} limits What this caller may put in a role.
 * @return {CustomRoleResult} The validated role, or why it was refused.
 */
export function validateCustomRole(
  input: CustomRoleInput,
  limits: CustomRoleLimits,
): CustomRoleResult {
  const name = text(input.name);
  if (name.length < 2) {
    return {
      ok: false,
      message: "Give the role a name of at least 2 characters.",
    };
  }
  if (name.length > MAX_ROLE_NAME_LENGTH) {
    return {
      ok: false,
      message: "A role name cannot be longer than " +
        `${MAX_ROLE_NAME_LENGTH} characters.`,
    };
  }

  const description = text(input.description);
  if (description.length > MAX_ROLE_DESCRIPTION_LENGTH) {
    return {
      ok: false,
      message:
        "A role description cannot be longer than " +
        `${MAX_ROLE_DESCRIPTION_LENGTH} characters.`,
    };
  }

  /*
   * Editing keeps the id it was created with, so that renaming a role does not
   * strand the members who hold it. Creating derives one from the name.
   */
  const id = input.id === undefined || input.id === null || input.id === "" ?
    safeRoleId(name) :
    text(input.id);
  if (id === "") {
    return {
      ok: false,
      message: "Give the role a name with at least one letter or number in it.",
    };
  }
  const idBlocker = roleIdBlocker(id);
  if (idBlocker) return {ok: false, message: idBlocker};

  if (!Array.isArray(input.permissions)) {
    return {ok: false, message: "Choose what this role may do."};
  }
  const chosen = new Set<string>();
  for (const value of input.permissions) {
    if (!isPermission(value)) {
      return {
        ok: false,
        message: `"${String(value)}" is not a permission this system knows.`,
      };
    }
    chosen.add(value);
  }
  if (chosen.size === 0) {
    return {
      ok: false,
      message: "Choose at least one thing this role may do.",
    };
  }
  if (chosen.has("team.manage_superadmins") &&
      !limits.actorMayManageSuperadmins) {
    return {
      ok: false,
      message:
        "Only someone who can manage superadmins may create a role that " +
        "grants the superadmin role.",
    };
  }

  return {
    ok: true,
    role: {
      id,
      name,
      description,
      permissions: PERMISSIONS.filter((permission) => chosen.has(permission)),
    },
  };
}
