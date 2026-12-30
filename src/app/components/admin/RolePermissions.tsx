import React, {useMemo} from "react";
import {
  PERMISSION_GROUPS,
  groupGrantedPermissions,
  permissionSummary,
} from "../../../lib/permissions";

/*
 * Two ways of showing what a role may do: as a list, and as a form.
 *
 * Both read the same arrangement of the catalogue, PERMISSION_GROUPS, so a
 * built-in role's list and a custom role's checkboxes group the permissions
 * under the same headings in the same order. Someone comparing "Finance" with a
 * role they are building reads the two side by side without translating.
 *
 * Every permission carries its catalogue summary. The dotted name is shown too,
 * quietly, because it is what the audit log and this repository's documents call
 * it - but the sentence is the thing being chosen.
 */

/** What a role may do, grouped by area and read-only. */
export function RolePermissionList({permissions}: {permissions: readonly string[]}) {
  const granted = useMemo(
    () => groupGrantedPermissions(permissions), [permissions]);

  if (granted.length === 0) {
    return <p className="admin-state-message">This role grants nothing.</p>;
  }

  return (
    <div className="admin-permission-groups">
      {granted.map(({group, permissions: held}) => (
        <section key={group.id} className="admin-permission-group">
          <h5 className="admin-permission-group-title">
            {group.label}
            <span className="admin-permission-count">
              {held.length} of {group.permissions.length}
            </span>
          </h5>
          <ul className="admin-permission-list">
            {held.map((permission) => (
              <li key={permission}>
                {permissionSummary(permission)}
                <code>{permission}</code>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export interface PermissionPickerProps {
  /** The permissions ticked right now. */
  selected: ReadonlySet<string>;
  /** Called with the whole new selection. */
  onChange: (next: Set<string>) => void;
  /**
   * Permissions this person may not grant, with the reason shown beside them.
   * Used for team.manage_superadmins, which only somebody who holds it may put
   * into a role.
   */
  withheld?: ReadonlyMap<string, string>;
  /** Whether the whole form is busy. */
  disabled?: boolean;
}

/** Choosing what a custom role may do, by area. */
export function PermissionPicker({
  selected,
  onChange,
  withheld,
  disabled = false,
}: PermissionPickerProps) {
  const toggle = (permission: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(permission);
    else next.delete(permission);
    onChange(next);
  };

  const toggleGroup = (permissions: readonly string[], on: boolean) => {
    const next = new Set(selected);
    for (const permission of permissions) {
      // A withheld permission is never swept in by a group toggle: the server
      // would refuse the save, and the person would not know which tick did it.
      if (withheld?.has(permission)) continue;
      if (on) next.add(permission);
      else next.delete(permission);
    }
    onChange(next);
  };

  return (
    <div className="admin-permission-groups">
      {PERMISSION_GROUPS.map((group) => {
        const available = group.permissions.filter(
          (permission) => !withheld?.has(permission));
        const chosen = available.filter((permission) => selected.has(permission));
        const all = available.length > 0 && chosen.length === available.length;
        const some = chosen.length > 0 && !all;
        return (
          <fieldset key={group.id} className="admin-permission-group">
            <legend className="admin-permission-group-title">
              {group.label}
              <span className="admin-permission-count">
                {chosen.length} of {group.permissions.length}
              </span>
            </legend>
            {available.length > 0 && (
              <label className="admin-permission-all">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(node) => {
                    // The in-between state is the only honest answer when part
                    // of a group is ticked, and HTML has no attribute for it.
                    if (node) node.indeterminate = some;
                  }}
                  disabled={disabled}
                  onChange={(event) => toggleGroup(available, event.target.checked)}
                />
                <span>Everything in {group.label}</span>
              </label>
            )}
            <ul className="admin-permission-choices">
              {group.permissions.map((permission) => {
                const reason = withheld?.get(permission);
                return (
                  <li key={permission}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.has(permission)}
                        disabled={disabled || reason !== undefined}
                        onChange={(event) => toggle(permission, event.target.checked)}
                      />
                      <span>
                        {permissionSummary(permission)}
                        <code>{permission}</code>
                        {reason && (
                          <span className="admin-permission-withheld">{reason}</span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}
    </div>
  );
}
