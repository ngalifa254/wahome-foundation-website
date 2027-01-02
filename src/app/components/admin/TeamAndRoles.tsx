import React, {useCallback, useEffect, useMemo, useState} from "react";
import {sendPasswordResetEmail} from "firebase/auth";
import {UserMinus, UserPlus, X} from "lucide-react";
import {auth} from "../../../lib/adminAuth";
import {RolesTab} from "./RolesTab";
import {AuditLogTab} from "./AuditLogTab";
import {
  addTeamMember,
  errorMessage,
  formatLastSignIn,
  listRoles,
  listTeamAuditLog,
  listTeamMembers,
  removeTeamMember,
  roleLabels,
  setTeamMemberRoles,
  type AuditEntry,
  type RoleSummary,
  type TeamMember,
} from "./teamApi";
import type {ConfirmRequest} from "./ConfirmDialog";
import "./TeamAndRoles.css";

/*
 * Settings → Team & roles: who is on the team, what each role may do, and what
 * has been changed.
 *
 * Reading it needs team.view; every change needs team.manage, and giving or
 * taking away the superadmin role needs team.manage_superadmins on top. The
 * server checks all three again on every call - what is decided here is only
 * which controls are worth drawing.
 *
 * Two protections are enforced in both places. Only somebody with
 * team.manage_superadmins may touch a superadmin, and the last superadmin can
 * neither be removed nor demoted, by anyone including themselves. The second is
 * not a nicety: every path to team.manage runs through a role only a superadmin
 * can assign, so an organisation that loses its last one cannot get back into
 * this screen at all. The checks here let the screen explain why a control is
 * disabled; the server's are what make it true.
 */

type TeamTab = "team" | "roles" | "audit";

/*
 * Whether Roles and Audit log are shown.
 *
 * The one switch. Everything behind both tabs is still here and still
 * working: RolesTab and AuditLogTab are untouched, listRoles and
 * listTeamAuditLog are still served and still behind team.view, the audit
 * collection is still written on every change, and the roles this screen
 * reads are still the roles the server resolves. Only the two buttons are
 * gone. Set this to true and both come back with nothing else to change.
 *
 * The render branches for them are deliberately left below rather than
 * deleted, so turning this on does not need them written again.
 */
const SHOW_ROLES_AND_AUDIT_TABS = false;

const ALL_TABS: Array<{id: TeamTab; label: string}> = [
  {id: "team", label: "Team"},
  {id: "roles", label: "Roles"},
  {id: "audit", label: "Audit log"},
];

const TABS: Array<{id: TeamTab; label: string}> = SHOW_ROLES_AND_AUDIT_TABS ?
  ALL_TABS :
  ALL_TABS.filter((entry) => entry.id === "team");

export interface TeamAndRolesProps {
  /** The signed-in account, so it can be marked and protected. */
  currentUid: string;
  /** Whether this person holds team.manage. */
  canManage: boolean;
  /** Whether this person holds team.manage_superadmins. */
  canManageSuperadmins: boolean;
  confirm: (request: ConfirmRequest) => Promise<boolean>;
}

export function TeamAndRoles({
  currentUid,
  canManage,
  canManageSuperadmins,
  confirm,
}: TeamAndRolesProps) {
  const [tab, setTab] = useState<TeamTab>("team");
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [auditError, setAuditError] = useState("");
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);

  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRoles, setNewRoles] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [teamError, setTeamError] = useState("");
  const [teamMessage, setTeamMessage] = useState("");
  const [pendingSetupEmail, setPendingSetupEmail] = useState("");
  const [isResending, setIsResending] = useState(false);

  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [editRoles, setEditRoles] = useState<Set<string>>(new Set());
  const [busyMember, setBusyMember] = useState("");

  const rolesById = useMemo(
    () => new Map(roles.map((role) => [role.id, role])), [roles]);

  /** Every superadmin on the team, by the same rule the server uses. */
  const superadminUids = useMemo(
    () => members
      .filter((member) => member.role === "superadmin")
      .map((member) => member.id),
    [members],
  );

  const loadTeam = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const [team, catalogue] = await Promise.all([
        listTeamMembers(undefined as void),
        listRoles(undefined as void),
      ]);
      setMembers(team.members);
      setRoles(catalogue.roles);
    } catch (cause) {
      setMembers([]);
      setRoles([]);
      setLoadError(errorMessage(cause,
        "Could not load the team. Please try again."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async () => {
    setIsLoadingAudit(true);
    setAuditError("");
    try {
      const {entries: loaded} = await listTeamAuditLog({});
      setEntries(loaded);
    } catch (cause) {
      setEntries([]);
      setAuditError(errorMessage(cause,
        "Could not load the audit log. Please try again."));
    } finally {
      setIsLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  // Loaded when the tab is opened, and again after any change, so the newest
  // entry is the one the person just caused.
  useEffect(() => {
    if (tab === "audit") void loadAudit();
  }, [tab, loadAudit]);

  const afterChange = useCallback(() => {
    void loadTeam();
    if (tab === "audit") void loadAudit();
  }, [loadTeam, loadAudit, tab]);

  const closeAddForm = () => {
    setIsAdding(false);
    setNewName("");
    setNewEmail("");
    setNewRoles(new Set());
    setPendingSetupEmail("");
  };

  const handleAdd = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setTeamError("");
    setTeamMessage("");
    setPendingSetupEmail("");
    const email = newEmail.trim().toLowerCase();
    try {
      const added = await addTeamMember({
        displayName: newName.trim(),
        email,
        roles: [...newRoles],
      });
      setTeamMessage(`${added.displayName} was added as ` +
        `${roleLabels(added.roles, rolesById).join(", ")}.`);
      afterChange();
      /*
       * The password setup email is sent from the browser, as it always has
       * been: Firebase Auth's own template, addressed to the account the
       * callable just created. The account exists either way, so a failure
       * here offers a retry rather than undoing anything.
       */
      if (!auth) {
        setPendingSetupEmail(added.email);
        setTeamError("The account was created, but Firebase Auth is " +
          "unavailable to send the password setup email.");
        return;
      }
      try {
        await sendPasswordResetEmail(auth, added.email);
        setTeamMessage(`${added.displayName} was added. A password setup ` +
          `email was sent to ${added.email}.`);
        closeAddForm();
      } catch {
        setPendingSetupEmail(added.email);
        setTeamError("The account was created, but the password setup email " +
          "could not be sent. You can retry below.");
      }
    } catch (cause) {
      setTeamError(errorMessage(cause, "Could not add the team member."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleResend = async () => {
    if (!auth || !pendingSetupEmail) return;
    setIsResending(true);
    setTeamError("");
    try {
      await sendPasswordResetEmail(auth, pendingSetupEmail);
      setTeamMessage(`A password setup email was sent to ${pendingSetupEmail}.`);
      closeAddForm();
    } catch {
      setTeamError("The password setup email could not be sent. Check " +
        "Firebase Authentication email settings and try again.");
    } finally {
      setIsResending(false);
    }
  };

  const startEditing = (member: TeamMember) => {
    setTeamError("");
    setTeamMessage("");
    setEditing(member);
    setEditRoles(new Set(member.roles.length > 0 ?
      member.roles :
      // An account that predates the migration carries no roles array. The
      // role it resolves to is the honest starting point for an edit.
      [member.role === "superadmin" ? "superadmin" : "staff-legacy"]));
  };

  const handleSaveRoles = async () => {
    if (!editing) return;
    const next = [...editRoles];
    const losingSuperadmin = editing.role === "superadmin" &&
      !editRoles.has("superadmin");
    if (losingSuperadmin) {
      const isSelf = editing.id === currentUid;
      const confirmed = await confirm({
        title: isSelf ?
          "Give up your own superadmin role?" :
          `Take the superadmin role from ${editing.displayName}?`,
        body: isSelf ?
          "You will keep only " +
            `${roleLabels(next, rolesById).join(", ")}, which does not ` +
            "include managing the team. You will not be able to give the " +
            "role back to yourself." :
          `${editing.displayName} will keep only ` +
            `${roleLabels(next, rolesById).join(", ")}.`,
        confirmLabel: "Change roles",
        destructive: true,
      });
      if (!confirmed) return;
    }
    setBusyMember(editing.id);
    setTeamError("");
    setTeamMessage("");
    try {
      await setTeamMemberRoles({uid: editing.id, roles: next});
      setTeamMessage(`${editing.displayName} is now ` +
        `${roleLabels(next, rolesById).join(", ")}.`);
      setEditing(null);
      afterChange();
    } catch (cause) {
      setTeamError(errorMessage(cause, "Could not change their roles."));
    } finally {
      setBusyMember("");
    }
  };

  const handleRemove = async (member: TeamMember) => {
    setTeamError("");
    setTeamMessage("");
    const confirmed = await confirm({
      title: `Remove ${member.displayName || member.email}?`,
      body:
        `${member.email || member.displayName} will lose access to the ` +
        "dashboard right away and their sign-in will be deleted. Records " +
        "they confirmed keep their history. You can add them again later.",
      confirmLabel: "Remove user",
      destructive: true,
    });
    if (!confirmed) return;
    setBusyMember(member.id);
    try {
      await removeTeamMember({uid: member.id});
      setTeamMessage(`${member.displayName || member.email} was removed.`);
      afterChange();
    } catch (cause) {
      setTeamError(errorMessage(cause, "Could not remove this team member."));
    } finally {
      setBusyMember("");
    }
  };

  /** Why this member's roles cannot be edited here, or "" when they can. */
  const roleEditBlocker = (member: TeamMember): string => {
    if (!canManage) return "You do not have permission to change the team.";
    if (member.role === "superadmin" && !canManageSuperadmins) {
      return "Only someone who can manage superadmins may change this.";
    }
    return "";
  };

  /** Why this member cannot be removed, or "" when they can. */
  const removalBlocker = (member: TeamMember): string => {
    if (!canManage) return "You do not have permission to change the team.";
    if (member.id === currentUid) return "You cannot remove your own account.";
    if (member.role === "superadmin") {
      if (!canManageSuperadmins) {
        return "Only someone who can manage superadmins may remove a superadmin.";
      }
      if (superadminUids.length <= 1) {
        return "The last superadmin cannot be removed.";
      }
    }
    return "";
  };

  /** The roles a checkbox list may offer, with a reason for any it may not. */
  const roleChoiceBlocker = (roleId: string): string =>
    roleId === "superadmin" && !canManageSuperadmins ?
      "Only someone who can manage superadmins may grant this role." :
      "";

  const renderRoleChoices = (
    selected: Set<string>,
    onChange: (next: Set<string>) => void,
    idPrefix: string,
  ) => (
    <ul className="admin-role-choices">
      {roles.map((role) => {
        const blocker = roleChoiceBlocker(role.id);
        return (
          <li key={role.id}>
            <label htmlFor={`${idPrefix}-${role.id}`}>
              <input
                id={`${idPrefix}-${role.id}`}
                type="checkbox"
                checked={selected.has(role.id)}
                disabled={isSaving || blocker !== ""}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(role.id);
                  else next.delete(role.id);
                  onChange(next);
                }}
              />
              <span>
                {role.name}
                <span className="admin-role-choice-note">
                  {role.permissions.length}{" "}
                  {role.permissions.length === 1 ? "permission" : "permissions"}
                  {blocker && ` · ${blocker}`}
                </span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section
      aria-labelledby="settings-team-heading"
      className="admin-settings-section"
    >
      <h3 id="settings-team-heading" className="admin-section-title">
        Team &amp; roles
      </h3>

      {/* One tab is not a choice, so the row only appears when there are two. */}
      {TABS.length > 1 && (
        <div className="admin-tabs-row mt-3">
          <div className="flex flex-wrap gap-3 text-[11px]">
            {TABS.map(({id, label}) => (
              <button
                key={id}
                type="button"
                className="admin-tab"
                aria-pressed={tab === id}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!canManage && (
        <p role="status" className="admin-note mt-4">
          You can see the team and the roles. Changing either needs the
          permission to manage the team.
        </p>
      )}

      {tab === "team" && (
        <div className="mt-4">
          {teamMessage && (
            <p role="status" className="mt-3 text-sm text-foreground">{teamMessage}</p>
          )}
          {teamError && <p role="alert" className="admin-state-message">{teamError}</p>}

          {canManage && !isAdding && (
            <button
              type="button"
              onClick={() => {
                setTeamError("");
                setTeamMessage("");
                setIsAdding(true);
              }}
              className="admin-primary-button flex items-center gap-2"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />New member
            </button>
          )}

          {isAdding && canManage && (
            <section
              aria-labelledby="add-member-heading"
              className="admin-form admin-settings-section mt-4"
            >
              <div className="mb-4 flex items-start justify-between gap-4">
                <h4 id="add-member-heading" className="admin-section-title">
                  Add a team member
                </h4>
                <button
                  type="button"
                  onClick={closeAddForm}
                  aria-label="Close the New member form"
                  className="admin-icon-button"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={(event) => void handleAdd(event)}>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <label>
                    Name
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      autoComplete="name"
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                    />
                  </label>
                  <label>
                    Email
                    <input
                      required
                      type="email"
                      maxLength={254}
                      autoComplete="email"
                      value={newEmail}
                      onChange={(event) => setNewEmail(event.target.value)}
                    />
                  </label>
                </div>
                <h5 className="admin-section-title mt-4 text-base">Roles</h5>
                <p className="admin-field-help">
                  At least one. Somebody with no role can sign in and see
                  nothing, so there is no such thing as a member without one.
                </p>
                {renderRoleChoices(newRoles, setNewRoles, "new-member")}
                <div className="mt-4 flex gap-2">
                  <button
                    type="submit"
                    disabled={isSaving || newRoles.size === 0}
                    className="admin-primary-button flex items-center gap-2 disabled:opacity-60"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    {isSaving ? "Adding…" : "Create account"}
                  </button>
                  <button
                    type="button"
                    onClick={closeAddForm}
                    disabled={isSaving}
                    className="admin-quiet-button"
                  >
                    Cancel
                  </button>
                </div>
              </form>
              {pendingSetupEmail && (
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  disabled={isResending}
                  className="admin-secondary-button mt-3 disabled:opacity-60"
                >
                  {isResending ? "Sending…" : "Resend password setup email"}
                </button>
              )}
            </section>
          )}

          {isLoading ? (
            <p role="status" className="admin-state-message">Loading the team…</p>
          ) : loadError ? (
            <p role="alert" className="admin-state-message">{loadError}</p>
          ) : members.length === 0 ? (
            <p className="admin-state-message">No team members found.</p>
          ) : (
            <div className="admin-data-table-wrap mt-4">
              <table className="admin-data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th className="admin-col-lg">Email</th>
                    <th>Roles</th>
                    <th className="admin-col-md">Last sign-in</th>
                    <th className="admin-col-actions">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => {
                    const cannotEdit = roleEditBlocker(member);
                    const cannotRemove = removalBlocker(member);
                    const labels = roleLabels(member.roles, rolesById);
                    return (
                      <tr key={member.id}>
                        <td>
                          <span
                            className="admin-cell-truncate font-medium text-foreground"
                            title={member.displayName || member.email}
                          >
                            {member.displayName || member.email || "—"}
                            {member.id === currentUid && (
                              <span className="font-normal text-muted-foreground"> (you)</span>
                            )}
                          </span>
                          <span className="admin-cell-truncate admin-cell-sub admin-sub-lg">
                            {member.email || "no email on record"}
                          </span>
                        </td>
                        <td className="admin-col-lg">
                          <span className="admin-cell-truncate" title={member.email}>
                            {member.email || "—"}
                          </span>
                        </td>
                        <td>
                          {labels.length === 0 ? (
                            <span title="This account predates roles; it resolves by its old role field.">
                              {member.role === "superadmin" ? "Superadmin" : "Staff"}
                              <span className="admin-cell-sub">not migrated</span>
                            </span>
                          ) : (
                            <span className="admin-cell-truncate" title={labels.join(", ")}>
                              {labels.join(", ")}
                            </span>
                          )}
                        </td>
                        <td className="admin-col-md nowrap">
                          {formatLastSignIn(member.lastSignInAt)}
                        </td>
                        <td className="admin-col-actions text-right">
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="admin-quiet-button"
                              onClick={() => startEditing(member)}
                              disabled={cannotEdit !== "" || busyMember === member.id}
                              title={cannotEdit || undefined}
                            >
                              Edit roles
                            </button>
                            <button
                              type="button"
                              className="admin-quiet-button inline-flex items-center gap-1.5"
                              onClick={() => void handleRemove(member)}
                              disabled={cannotRemove !== "" || busyMember === member.id}
                              title={cannotRemove || undefined}
                            >
                              <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                              {busyMember === member.id ? "Working…" : "Remove"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {editing && (
            <section
              aria-labelledby="edit-roles-heading"
              className="admin-form admin-settings-section mt-4"
            >
              <div className="mb-4 flex items-start justify-between gap-4">
                <h4 id="edit-roles-heading" className="admin-section-title">
                  {editing.displayName || editing.email}&rsquo;s roles
                </h4>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  aria-label="Close the roles form"
                  className="admin-icon-button"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {editing.id === currentUid && editing.role === "superadmin" &&
                superadminUids.length <= 1 && (
                <p role="status" className="admin-note">
                  You are the last superadmin. Give someone else the role before
                  giving up your own, or there will be no way back into this
                  screen.
                </p>
              )}
              {renderRoleChoices(editRoles, setEditRoles, "edit-member")}
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveRoles()}
                  disabled={busyMember === editing.id || editRoles.size === 0}
                  className="admin-primary-button disabled:opacity-60"
                >
                  {busyMember === editing.id ? "Saving…" : "Save roles"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  disabled={busyMember === editing.id}
                  className="admin-quiet-button"
                >
                  Cancel
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {tab === "roles" && (
        isLoading ? (
          <p role="status" className="admin-state-message">Loading the roles…</p>
        ) : loadError ? (
          <p role="alert" className="admin-state-message">{loadError}</p>
        ) : (
          <RolesTab
            roles={roles}
            canManage={canManage}
            canManageSuperadmins={canManageSuperadmins}
            onChanged={afterChange}
            confirm={confirm}
          />
        )
      )}

      {tab === "audit" && (
        <div className="mt-4">
          <AuditLogTab
            entries={entries}
            isLoading={isLoadingAudit}
            error={auditError}
          />
        </div>
      )}
    </section>
  );
}
