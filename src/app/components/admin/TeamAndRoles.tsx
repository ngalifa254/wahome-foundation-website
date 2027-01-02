import React, {useCallback, useEffect, useMemo, useState} from "react";
import {sendPasswordResetEmail} from "firebase/auth";
import {History, MoreHorizontal, UserPlus, X} from "lucide-react";
import {auth} from "../../../lib/adminAuth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../ui/sheet";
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
 * The audit log is no longer only behind its hidden tab: the Activity log
 * button in the heading opens the same component in a side panel, and that is
 * the way in. Turning this on would give it a second one, which is harmless.
 *
 * The render branches for them are deliberately left below rather than
 * deleted, so turning this on does not need them written again.
 */
const SHOW_ROLES_AND_AUDIT_TABS = false;

/*
 * The same row-menu item as the dashboard's lists, copied rather than shared
 * because it is one string and the dashboard holds its own copy at module
 * scope: see menuItemClass in EventRegistrationsDashboard.tsx. A disabled item
 * stays readable at half opacity, which is what carries the reason next to it.
 */
const menuItemClass =
  "cursor-pointer flex-wrap rounded-sm px-2 py-1.5 text-sm outline-none " +
  "focus:bg-muted data-[disabled]:opacity-50";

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
  /*
   * Whether this person may read the audit log, which is team.view - the same
   * permission listTeamAuditLog checks, and the one whose catalogue summary
   * reads "See the team list, the roles and the audit log".
   *
   * It is passed in rather than assumed, even though the dashboard only
   * renders this screen to somebody who already holds team.view, so the
   * button has a stated gate rather than an incidental one. If the log is
   * ever given a permission of its own, this prop is the single place the
   * caller changes.
   */
  canViewAuditLog: boolean;
  confirm: (request: ConfirmRequest) => Promise<boolean>;
}

export function TeamAndRoles({
  currentUid,
  canManage,
  canManageSuperadmins,
  canViewAuditLog,
  confirm,
}: TeamAndRolesProps) {
  const [tab, setTab] = useState<TeamTab>("team");
  /* The activity log panel, which is how the audit log is reached. */
  const [isActivityOpen, setIsActivityOpen] = useState(false);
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

  /*
   * The confirmation that appears beside the row that changed and then goes
   * away on its own, because it reports something the row itself already
   * shows: the roles column next to it is the new answer.
   *
   * An error is not this. An error is the reason a change did not happen, it
   * is not visible anywhere else on the screen, and timing out would lose
   * it — so teamError stays until it is dismissed.
   */
  const [rowNotice, setRowNotice] =
    useState<{uid: string; text: string; fading: boolean} | null>(null);

  /*
   * Two timers rather than one. The first starts the fade, the second takes
   * the element out of the DOM once it has finished, so what is left behind
   * is nothing at all and not an invisible line that a screen reader still
   * reads out.
   */
  useEffect(() => {
    if (!rowNotice || rowNotice.fading) return undefined;
    const fade = window.setTimeout(
      () => setRowNotice((current) => current ? {...current, fading: true} : null),
      4000,
    );
    return () => window.clearTimeout(fade);
  }, [rowNotice]);

  useEffect(() => {
    if (!rowNotice?.fading) return undefined;
    const remove = window.setTimeout(() => setRowNotice(null), 600);
    return () => window.clearTimeout(remove);
  }, [rowNotice]);

  /*
   * Escape closes the open editor, as the ✕ beside its heading does.
   *
   * Not while the activity panel is open. The panel is a dialog and takes
   * Escape for itself; without this guard one press would close the panel and
   * throw away an open role editor behind it, which is not what was asked
   * for and would not be visible when it happened.
   */
  useEffect(() => {
    if (!editing || isActivityOpen) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && busyMember === "") setEditing(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [editing, busyMember, isActivityOpen]);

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

  /*
   * Loaded when the log is opened, and again after any change, so the newest
   * entry is the one the person just caused.
   *
   * Either way in triggers it: the panel, which is the way in now, and the
   * hidden tab, so that flipping SHOW_ROLES_AND_AUDIT_TABS back on does not
   * leave the tab showing an empty log. Nothing is fetched for somebody who
   * never opens it, which is the point of fetching here rather than on mount.
   */
  useEffect(() => {
    if (isActivityOpen || tab === "audit") void loadAudit();
  }, [isActivityOpen, tab, loadAudit]);

  const afterChange = useCallback(() => {
    void loadTeam();
    // Only while the log is on screen; opening it later fetches it fresh.
    if (isActivityOpen || tab === "audit") void loadAudit();
  }, [loadTeam, loadAudit, isActivityOpen, tab]);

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
    setRowNotice(null);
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
      // Beside the row it describes, not at the top of the screen: by the
      // time this is read the editor below it has closed, and the roles
      // column one cell to the left already says the same thing.
      setRowNotice({
        uid: editing.id,
        text: `${editing.displayName} is now ` +
          `${roleLabels(next, rolesById).join(", ")}.`,
        fading: false,
      });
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

  /** The same reason as roleEditBlocker, short enough for a menu. */
  const roleEditBlockerShort = (member: TeamMember): string => {
    if (!canManage) return "Not allowed";
    if (member.role === "superadmin" && !canManageSuperadmins) {
      return "Superadmins only";
    }
    return "";
  };

  /*
   * The same reason as removalBlocker, short enough for a menu.
   *
   * removalBlocker writes a sentence, which belonged on a button's tooltip
   * where there was room for one. In the menu the reason sits beside the word
   * "Remove" in an 8rem-wide panel, so it has to be a phrase. The two are kept
   * in step by testing them against the same member, not by sharing a string.
   */
  const removalBlockerShort = (member: TeamMember): string => {
    if (!canManage) return "Not allowed";
    if (member.id === currentUid) return "Your own account";
    if (member.role === "superadmin") {
      if (!canManageSuperadmins) return "Superadmins only";
      if (superadminUids.length <= 1) return "The last superadmin";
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
              {/*
                * The role's name, and nothing else unless it cannot be
                * given.
                *
                * "N permissions" counted something nobody chooses a role by -
                * a role is picked by what it is called, and the count only
                * said how long a list it would have been. The note element is
                * rendered only when there is a reason to show, because it is
                * display:block and an empty one still takes a line's height,
                * which is the gap this is meant not to leave.
                */}
              <span>
                {role.name}
                {blocker && (
                  <span className="admin-role-choice-note">{blocker}</span>
                )}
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
      {/*
        * The heading, with the way into the activity log at the other end of
        * its line. items-center rather than baseline: the button is 40px tall
        * and would drag an 18px heading off its own line otherwise.
        */}
      <div className="flex items-center justify-between gap-4">
        <h3 id="settings-team-heading" className="admin-section-title">
          Team &amp; roles
        </h3>
        {canViewAuditLog && (
          <button
            type="button"
            onClick={() => setIsActivityOpen(true)}
            className="admin-secondary-button admin-activity-button"
            aria-label="Activity log"
          >
            <History className="h-4 w-4" aria-hidden="true" />
            {/*
              * Below 640px the icon is the whole button, so the name is
              * carried by aria-label above, which is on the button at every
              * width. The padding narrows at the same breakpoint, in
              * TeamAndRoles.css.
              */}
            <span className="hidden sm:inline">Activity log</span>
          </button>
        )}
      </div>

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
          {/*
            * An error waits to be dismissed. Unlike a confirmation it is not
            * restating something the table already shows — it is the reason
            * a change did not happen, and fading it out would take the only
            * account of that away from somebody who looked up a moment too
            * late.
            */}
          {teamError && (
            <div role="alert" className="admin-state-message flex items-start justify-between gap-3">
              <span>{teamError}</span>
              <button
                type="button"
                onClick={() => setTeamError("")}
                aria-label="Dismiss this error"
                className="admin-icon-button shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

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
              <table className="admin-data-table admin-team-table">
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
                    const isOpen = editing?.id === member.id;
                    const notice = rowNotice?.uid === member.id ? rowNotice : null;
                    return (
                      <React.Fragment key={member.id}>
                      <tr>
                        {/*
                          * One line. The email had a column of its own and a
                          * second copy under the name, which is what made
                          * every row two lines tall for no extra information.
                          */}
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
                        </td>
                        <td className="admin-col-lg">
                          <span className="admin-cell-truncate" title={member.email}>
                            {member.email || "—"}
                          </span>
                        </td>
                        <td>
                          {labels.length === 0 ? (
                            // Beside the role rather than under it, so an
                            // unmigrated account does not cost the row a
                            // second line.
                            <span title="This account predates roles; it resolves by its old role field.">
                              {member.role === "superadmin" ? "Superadmin" : "Staff"}
                              <span className="text-muted-foreground"> · not migrated</span>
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
                        {/*
                          * One ⋯ trigger, the same as the one on Sponsor
                          * enquiries and the other dashboard lists.
                          *
                          * Two full-width buttons could not fit the 56px
                          * action column, so they widened the row and wrapped;
                          * a single 32px trigger is what the column was sized
                          * for. stopPropagation is here because this cell's
                          * controls belong to the member, not to the row: no
                          * handler sits on the <tr> today, and this is what
                          * keeps that true if one is ever added.
                          */}
                        <td
                          className="admin-col-actions text-right"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Actions for ${member.displayName || member.email}`}
                                aria-expanded={isOpen ? true : undefined}
                                aria-controls={isOpen ? `edit-roles-${member.id}` : undefined}
                                className="inline-grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              className="min-w-[8rem] rounded-md border border-border bg-card p-1 text-foreground shadow-md"
                            >
                              <DropdownMenuItem
                                className={menuItemClass}
                                disabled={cannotEdit !== "" || busyMember === member.id}
                                onSelect={() => isOpen ? setEditing(null) : startEditing(member)}
                              >
                                {isOpen ? "Close roles editor" : "Edit roles"}
                                {cannotEdit !== "" && (
                                  <span className="admin-menu-item-note">
                                    {roleEditBlockerShort(member)}
                                  </span>
                                )}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator className="-mx-1 my-1 h-px bg-border" />
                              <DropdownMenuItem
                                className={`${menuItemClass} text-destructive`}
                                disabled={cannotRemove !== "" || busyMember === member.id}
                                onSelect={() => void handleRemove(member)}
                              >
                                {busyMember === member.id ? "Working…" : "Remove"}
                                {cannotRemove !== "" && (
                                  <span className="admin-menu-item-note">
                                    {removalBlockerShort(member)}
                                  </span>
                                )}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                      {/*
                        * The confirmation, against the row it is about. It
                        * fades and then goes, because the roles cell above
                        * it is already the lasting record of the change.
                        */}
                      {notice && (
                        <tr className="admin-team-subrow">
                          <td colSpan={5}>
                            <p
                              role="status"
                              data-fading={notice.fading}
                              className="admin-row-notice"
                            >
                              {notice.text}
                            </p>
                          </td>
                        </tr>
                      )}
                      {/*
                        * The editor, in place under the member it edits. One
                        * at a time, because `editing` holds a single member:
                        * opening another closes this one.
                        */}
                      {isOpen && editing && (
                        <tr className="admin-team-subrow">
                          <td colSpan={5}>
                            <section
                              id={`edit-roles-${member.id}`}
                              aria-labelledby={`edit-roles-heading-${member.id}`}
                              className="admin-inline-editor"
                            >
                              <div className="mb-3 flex items-start justify-between gap-4">
                                <h4
                                  id={`edit-roles-heading-${member.id}`}
                                  className="admin-section-title"
                                >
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
                                  You are the last superadmin. Give someone else the role
                                  before giving up your own, or there will be no way back
                                  into this screen.
                                </p>
                              )}
                              {renderRoleChoices(editRoles, setEditRoles, `edit-member-${member.id}`)}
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
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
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

      {/*
        * The activity log, in a panel from the right.
        *
        * The same AuditLogTab the hidden tab renders, given the same three
        * props from the same listTeamAuditLog call - the panel is a place to
        * put it, not a second copy of it. Sheet is the repo's own Radix
        * dialog: it brings the ✕, Escape, the focus trap and the scroll lock,
        * so none of those are written here.
        *
        * Mounted only while open, so the log is built from the entries that
        * had just been fetched rather than from whatever was left over.
        */}
      {canViewAuditLog && (
        <Sheet open={isActivityOpen} onOpenChange={setIsActivityOpen}>
          <SheetContent
            side="right"
            aria-describedby="activity-log-description"
            className="admin-activity-panel w-full sm:max-w-md"
          >
            <SheetHeader className="border-b border-border p-6 pb-4">
              <SheetTitle className="admin-section-title">
                Activity log
              </SheetTitle>
              <SheetDescription id="activity-log-description">
                Every change to the team and to the roles, newest first.
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
              <AuditLogTab
                entries={entries}
                isLoading={isLoadingAudit}
                error={auditError}
              />
            </div>
          </SheetContent>
        </Sheet>
      )}
    </section>
  );
}
