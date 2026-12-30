import React, {useMemo, useState} from "react";
import {ChevronDown, ChevronRight, Pencil, Plus, Trash2, X} from "lucide-react";
import {PermissionPicker, RolePermissionList} from "./RolePermissions";
import {
  deleteCustomRole,
  errorMessage,
  saveCustomRole,
  type RoleSummary,
} from "./teamApi";
import type {ConfirmRequest} from "./ConfirmDialog";

/*
 * The Roles tab.
 *
 * The six built-in roles are read from code, not from Firestore, and are shown
 * read-only. That is not a simplification: resolvePermissions reads them out of
 * code too, so a roles/{roleId} document for a built-in is listed by nothing and
 * enforced by nothing. Letting someone edit one here would be letting them edit
 * a copy.
 *
 * Everything else is a custom role, stored in roles/{roleId} and editable. The
 * server decides the id from the name on first save and keeps it afterwards, so
 * a rename never strands the members holding it.
 */

export interface RolesTabProps {
  roles: RoleSummary[];
  /** Whether this person holds team.manage. */
  canManage: boolean;
  /** Whether this person holds team.manage_superadmins. */
  canManageSuperadmins: boolean;
  /** Reload the roles and the team after a change. */
  onChanged: () => void;
  confirm: (request: ConfirmRequest) => Promise<boolean>;
}

/** A role being written, before it is sent. */
interface RoleDraft {
  /** "" while creating, the role's id while editing. */
  id: string;
  name: string;
  description: string;
  permissions: Set<string>;
}

const EMPTY_DRAFT: RoleDraft = {
  id: "",
  name: "",
  description: "",
  permissions: new Set<string>(),
};

/** How many people hold a role, in words. */
function assignedLabel(count: number): string {
  if (count === 0) return "Assigned to nobody";
  return count === 1 ? "1 person holds it" : `${count} people hold it`;
}

export function RolesTab({
  roles,
  canManage,
  canManageSuperadmins,
  onChanged,
  confirm,
}: RolesTabProps) {
  const [expanded, setExpanded] = useState<string>("");
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busyRole, setBusyRole] = useState("");

  const builtIn = roles.filter((role) => role.builtIn);
  const custom = roles.filter((role) => !role.builtIn);

  /*
   * Only somebody who can manage superadmins may put that permission into a
   * role. Without the rule, anyone who can edit roles could write themselves
   * one that grants the superadmin role and assign it to themselves. The server
   * refuses it either way; this is so the checkbox explains itself rather than
   * failing on save.
   */
  const withheld = useMemo(() => {
    const map = new Map<string, string>();
    if (!canManageSuperadmins) {
      map.set("team.manage_superadmins",
        "Only someone who can manage superadmins may grant this.");
    }
    return map;
  }, [canManageSuperadmins]);

  const startCreating = () => {
    setError("");
    setMessage("");
    setDraft({...EMPTY_DRAFT, permissions: new Set(["admins.self.view"])});
  };

  const startEditing = (role: RoleSummary) => {
    setError("");
    setMessage("");
    setDraft({
      id: role.id,
      name: role.name,
      description: role.description,
      permissions: new Set(role.permissions),
    });
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setIsSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await saveCustomRole({
        ...(draft.id ? {id: draft.id} : {}),
        name: draft.name,
        description: draft.description,
        permissions: [...draft.permissions],
      });
      setMessage(saved.created ?
        `${saved.name} was created.` :
        `${saved.name} was saved.`);
      setDraft(null);
      onChanged();
    } catch (cause) {
      setError(errorMessage(cause, "Could not save the role. Please try again."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (role: RoleSummary) => {
    setError("");
    setMessage("");
    const confirmed = await confirm({
      title: `Delete the role ${role.name}?`,
      body:
        `${role.name} grants ${role.permissions.length} ` +
        `${role.permissions.length === 1 ? "permission" : "permissions"}. ` +
        "Deleting it does not change anybody's access, because no one holds " +
        "it. Anyone given it again later would have to be given a new role.",
      confirmLabel: "Delete role",
      destructive: true,
      irreversible: true,
    });
    if (!confirmed) return;
    setBusyRole(role.id);
    try {
      await deleteCustomRole({id: role.id});
      setMessage(`${role.name} was deleted.`);
      onChanged();
    } catch (cause) {
      setError(errorMessage(cause, "Could not delete the role. Please try again."));
    } finally {
      setBusyRole("");
    }
  };

  const renderRole = (role: RoleSummary) => {
    const isOpen = expanded === role.id;
    return (
      <li key={role.id} className="admin-role-card">
        <div className="admin-role-head">
          <button
            type="button"
            className="admin-quiet-button admin-role-toggle"
            aria-expanded={isOpen}
            onClick={() => setExpanded(isOpen ? "" : role.id)}
          >
            {isOpen ?
              <ChevronDown className="h-4 w-4" aria-hidden="true" /> :
              <ChevronRight className="h-4 w-4" aria-hidden="true" />}
            <span className="admin-role-name">{role.name}</span>
            <code className="admin-role-id">{role.id}</code>
          </button>
          <div className="admin-role-meta">
            <span>
              {role.permissions.length}{" "}
              {role.permissions.length === 1 ? "permission" : "permissions"}
            </span>
            <span>{assignedLabel(role.assignedCount)}</span>
            {role.builtIn && <span className="admin-role-badge">Built in</span>}
          </div>
          {canManage && !role.builtIn && (
            <div className="admin-role-actions">
              <button
                type="button"
                className="admin-quiet-button inline-flex items-center gap-1.5"
                onClick={() => startEditing(role)}
                disabled={isSaving || busyRole === role.id}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit
              </button>
              <button
                type="button"
                className="admin-quiet-button inline-flex items-center gap-1.5"
                onClick={() => void handleDelete(role)}
                disabled={isSaving || busyRole === role.id || role.assignedCount > 0}
                title={role.assignedCount > 0 ?
                  "Change these people's roles before deleting it." :
                  undefined}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {busyRole === role.id ? "Deleting…" : "Delete"}
              </button>
            </div>
          )}
        </div>
        {role.description && (
          <p className="admin-role-description">{role.description}</p>
        )}
        {isOpen && <RolePermissionList permissions={role.permissions} />}
      </li>
    );
  };

  return (
    <div className="admin-roles-tab">
      {message && <p role="status" className="mt-3 text-sm text-foreground">{message}</p>}
      {error && <p role="alert" className="admin-state-message">{error}</p>}

      {draft && (
        <section
          aria-labelledby="role-editor-heading"
          className="admin-form admin-settings-section mt-4"
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <h4 id="role-editor-heading" className="admin-section-title">
              {draft.id ? `Edit ${draft.name || draft.id}` : "New role"}
            </h4>
            <button
              type="button"
              onClick={() => setDraft(null)}
              aria-label="Close the role editor"
              className="admin-icon-button"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <form onSubmit={(event) => void handleSave(event)}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label>
                Name
                <input
                  required
                  minLength={2}
                  maxLength={60}
                  value={draft.name}
                  onChange={(event) =>
                    setDraft({...draft, name: event.target.value})}
                />
              </label>
              <label>
                Description
                <input
                  maxLength={300}
                  placeholder="What this role is for"
                  value={draft.description}
                  onChange={(event) =>
                    setDraft({...draft, description: event.target.value})}
                />
              </label>
            </div>
            {draft.id ? (
              <p className="admin-field-help mt-2">
                Saved as <code>{draft.id}</code>. Renaming the role keeps that
                id, so the people holding it keep it.
              </p>
            ) : (
              <p className="admin-field-help mt-2">
                The id is made from the name and never changes afterwards.
              </p>
            )}
            <h5 className="admin-section-title mt-5 text-base">
              What this role may do
            </h5>
            <p className="admin-field-help">
              {draft.permissions.size}{" "}
              {draft.permissions.size === 1 ? "permission" : "permissions"}{" "}
              chosen. A role has to grant at least one.
            </p>
            <PermissionPicker
              selected={draft.permissions}
              onChange={(permissions) => setDraft({...draft, permissions})}
              withheld={withheld}
              disabled={isSaving}
            />
            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                disabled={isSaving || draft.permissions.size === 0}
                className="admin-primary-button disabled:opacity-60"
              >
                {isSaving ? "Saving…" : draft.id ? "Save role" : "Create role"}
              </button>
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={isSaving}
                className="admin-quiet-button"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <section aria-labelledby="custom-roles-heading" className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 id="custom-roles-heading" className="admin-section-title text-base">
            Custom roles
          </h4>
          {canManage && !draft && (
            <button
              type="button"
              onClick={startCreating}
              className="admin-primary-button flex items-center gap-2"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />New role
            </button>
          )}
        </div>
        {custom.length === 0 ? (
          <p className="admin-state-message">
            No custom roles yet. The six built-in roles below cover the shapes
            the foundation has needed so far.
          </p>
        ) : (
          <ul className="admin-role-cards">{custom.map(renderRole)}</ul>
        )}
      </section>

      <section aria-labelledby="built-in-roles-heading" className="mt-6">
        <h4 id="built-in-roles-heading" className="admin-section-title text-base">
          Built-in roles
        </h4>
        <p className="admin-field-help">
          Defined in code and the same in both apps, so they cannot be edited
          here — or locked out of by an accident in Firestore.
        </p>
        <ul className="admin-role-cards">{builtIn.map(renderRole)}</ul>
      </section>
    </div>
  );
}
