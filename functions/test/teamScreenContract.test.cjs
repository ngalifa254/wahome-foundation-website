const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {describe, it} = require("node:test");
const {PERMISSION_GROUPS} = require("../lib/permissionGroups.js");
const {
  BUILT_IN_ROLES,
  PERMISSIONS,
  PERMISSION_CATALOGUE,
} = require("../lib/permissions.js");

/*
 * The Team & roles screen against the server it talks to.
 *
 * A callable is addressed by a string, so a renamed export and a stale caller
 * both compile and both pass a type check: the mistake only appears when
 * somebody clicks the button. These checks read both sides of the wire and
 * assert they still name the same eight functions.
 */

const read = (...parts) =>
  fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");

const server = read("src", "index.ts");
const api = read("..", "src", "app", "components", "admin", "teamApi.ts");
const screen = read("..", "src", "app", "components", "admin", "TeamAndRoles.tsx");
const rolesTab = read("..", "src", "app", "components", "admin", "RolesTab.tsx");
const picker = read("..", "src", "app", "components", "admin", "RolePermissions.tsx");

/** Every callable the Team screen's API layer names. */
const called = [...api.matchAll(/call<[\s\S]*?>\("(\w+)"\)/g)]
  .map((match) => match[1]);

describe("the Team & roles screen and its server", () => {
  it("calls the eight callables the server exports, and no others", () => {
    assert.deepEqual([...called].sort(), [
      "addTeamMember",
      "deleteCustomRole",
      "listRoles",
      "listTeamAuditLog",
      "listTeamMembers",
      "removeTeamMember",
      "saveCustomRole",
      "setTeamMemberRoles",
    ]);
    for (const callable of called) {
      assert.ok(server.includes(`export const ${callable} = onCall(`),
        `the screen calls ${callable}, which the server does not export`);
    }
  });

  it("goes through the API layer for every call, not httpsCallable directly", () => {
    /*
     * One place that knows the names, so this file only has to read one place.
     * It is also where a refusal is turned into a message, and the server's own
     * wording is what the person needs to read.
     */
    for (const [name, source] of [
      ["TeamAndRoles.tsx", screen],
      ["RolesTab.tsx", rolesTab],
    ]) {
      assert.equal(source.includes("httpsCallable"), false,
        `${name} calls httpsCallable itself instead of using teamApi`);
    }
  });

  it("names every action the audit log can record", () => {
    const auditTab = read(
      "..", "src", "app", "components", "admin", "AuditLogTab.tsx");
    const actions = [...server.matchAll(/action: "(\w+\.\w+)"/g)]
      .map((match) => match[1]);
    const conditional = [...server.matchAll(/\? "(\w+\.\w+)" : "(\w+\.\w+)"/g)]
      .flatMap((match) => [match[1], match[2]]);
    for (const action of new Set([...actions, ...conditional])) {
      assert.ok(auditTab.includes(`"${action}"`),
        `the audit log writes ${action} but the tab has no label for it, so ` +
        "it would be shown to a reader as a dotted id");
    }
  });
});

describe("the role editor", () => {
  it("can reach every permission in the catalogue", () => {
    /*
     * The picker renders PERMISSION_GROUPS and nothing else, so a permission
     * missing from the groups cannot be ticked - and its absence is invisible,
     * because what is missing is exactly what is not drawn.
     * permissionGroups.test.cjs asserts the groups cover the catalogue; this
     * asserts the picker is built from the groups.
     */
    assert.match(picker, /PERMISSION_GROUPS\.map\(\(group\) => \{/);
    const placed = PERMISSION_GROUPS.flatMap((group) => group.permissions);
    assert.equal(placed.length, PERMISSIONS.length);
  });

  it("shows what each permission does, not only its name", () => {
    assert.match(picker, /permissionSummary\(permission\)/);
  });

  it("withholds team.manage_superadmins from someone who lacks it", () => {
    assert.match(rolesTab,
      /if \(!canManageSuperadmins\) \{\s*\n\s*map\.set\("team\.manage_superadmins",/,
      "without this the role editor is an escalation: anyone who can edit " +
      "roles could write themselves one that grants the superadmin role");
  });

  it("never sweeps a withheld permission in with a group toggle", () => {
    assert.match(picker,
      /if \(withheld\?\.has\(permission\)\) continue;/,
      "a group toggle that ticked a withheld permission would make the save " +
      "fail with no sign of which tick did it");
  });

  it("refuses to save a role that grants nothing", () => {
    // The server refuses it too. Here it keeps the button from lying.
    assert.match(rolesTab, /disabled=\{isSaving \|\| draft\.permissions\.size === 0\}/);
  });
});

describe("the team tab's own protections", () => {
  it("will not save a member with no roles", () => {
    assert.match(screen, /disabled=\{isSaving \|\| newRoles\.size === 0\}/);
    assert.match(screen, /disabled=\{busyMember === editing\.id \|\| editRoles\.size === 0\}/);
  });

  it("works out the superadmins the same way the server does", () => {
    /*
     * The row's role field already resolves both the legacy field and the
     * array, the way holdsSuperadmin does, so the screen counts superadmins
     * off that rather than reading the array itself and disagreeing.
     */
    assert.match(screen,
      /members\s*\n?\s*\.filter\(\(member\) => member\.role === "superadmin"\)/);
    assert.match(screen, /superadminUids\.length <= 1/);
  });

  /*
   * Matched against the screen with its whitespace collapsed. The sentence is
   * the contract; where JSX happens to wrap it is not, and pinning the line
   * breaks meant re-indenting the warning counted as removing it.
   */
  it("warns the last superadmin before they give the role up", () => {
    assert.match(
      screen.replace(/\s+/g, " "),
      /You are the last superadmin\. Give someone else the role before giving up your own/,
    );
  });

  it("asks before taking the superadmin role away from anyone", () => {
    assert.match(screen, /const losingSuperadmin = editing\.role === "superadmin" &&\s*\n?\s*!editRoles\.has\("superadmin"\)/);
    assert.match(screen, /confirmLabel: "Change roles"/);
  });

  it("still sends the password setup email the dashboard always sent", () => {
    assert.match(screen, /sendPasswordResetEmail\(auth, added\.email\)/);
    assert.match(screen, /Resend password setup email/);
  });
});

/*
 * The two tabs that are built but not shown.
 *
 * Roles and Audit log were hidden behind a single flag rather than deleted,
 * so the thing worth pinning is that hiding them took nothing else away: the
 * server still serves all eight callables, the screen still holds both
 * panels, and one line brings them back.
 */
describe("the hidden Roles and Audit log tabs", () => {
  it("are hidden by one flag, set to false", () => {
    assert.match(screen, /const SHOW_ROLES_AND_AUDIT_TABS = false;/);
  });

  it("leave Team as the only tab while the flag is off", () => {
    assert.match(
      screen,
      /const TABS[\s\S]{0,160}?SHOW_ROLES_AND_AUDIT_TABS \?[\s\S]{0,120}?entry\.id === "team"/,
    );
  });

  it("hide the tab row itself rather than show a row of one", () => {
    assert.match(screen, /\{TABS\.length > 1 && \(/);
  });

  /*
   * The code behind both tabs stays. Deleting it would make the flag a lie:
   * turning it on has to bring working panels back, not empty branches.
   */
  it("keep both panels and their components in the screen", () => {
    assert.match(screen, /tab === "roles"/);
    assert.match(screen, /tab === "audit"/);
    assert.match(screen, /<RolesTab/);
    assert.match(screen, /<AuditLogTab/);
    assert.match(screen, /import \{RolesTab\}/);
    assert.match(screen, /import \{AuditLogTab\}/);
  });

  it("take no callable away from the server or the API layer", () => {
    for (const name of ["listRoles", "listTeamAuditLog", "saveCustomRole", "deleteCustomRole"]) {
      assert.ok(
        called.includes(name),
        `${name} is no longer called, so hiding the tabs removed a capability`,
      );
      assert.ok(
        server.includes(`export const ${name} =`),
        `${name} is no longer exported by the server`,
      );
    }
  });
});

/*
 * The team list: one line per member, the editor in place under it, and a
 * confirmation that goes away on its own.
 */
describe("the compact team list", () => {
  const flat = screen.replace(/\s+/g, " ");

  it("drops the duplicate email that made every row two lines", () => {
    assert.equal(
      /admin-cell-sub admin-sub-lg/.test(screen),
      false,
      "the stacked email sub-line is back under the name",
    );
  });

  it("keeps all four columns and both row actions", () => {
    for (const heading of ["Name", "Email", "Roles", "Last sign-in"]) {
      assert.ok(flat.includes(`<th>${heading}</th>`) ||
        flat.includes(`>${heading}</th>`), `the ${heading} column is gone`);
    }
    // Both actions are still offered; they live in the ⋯ menu now, which
    // "the row actions menu" below covers.
    assert.match(flat, /"Close roles editor" : "Edit roles"/);
    assert.match(flat, /: "Remove"\}/);
  });

  it("marks an unmigrated account beside the role, not under it", () => {
    assert.match(flat, /· not migrated/);
  });

  it("opens the editor in a row under the member it edits", () => {
    assert.match(screen, /id=\{`edit-roles-\$\{member\.id\}`\}/);
    assert.match(screen, /aria-controls=\{isOpen \? `edit-roles-\$\{member\.id\}` : undefined\}/);
    assert.match(screen, /className="admin-team-subrow"/);
  });

  /*
   * One editor at a time falls out of `editing` holding a single member
   * rather than a set, so opening one closes the last. The assertion is that
   * the row draws from that single value.
   */
  it("opens one at a time", () => {
    assert.match(screen, /const isOpen = editing\?\.id === member\.id;/);
    assert.match(screen, /useState<TeamMember \| null>\(null\)/);
  });

  it("closes on Escape and on the ✕", () => {
    assert.match(flat, /if \(event\.key === "Escape" && busyMember === ""\) setEditing\(null\);/);
    assert.match(screen, /window\.addEventListener\("keydown", closeOnEscape\)/);
    assert.match(screen, /aria-label="Close the roles form"/);
  });

  it("no longer keeps an editor at the bottom of the page", () => {
    assert.equal(
      /aria-labelledby="edit-roles-heading"/.test(screen),
      false,
      "the page-bottom editor is still there, so edits happen away from the row",
    );
  });

  it("puts the confirmation against the row, and fades it", () => {
    assert.match(screen, /setRowNotice\(\{/);
    assert.match(screen, /uid: editing\.id,/);
    assert.match(screen, /className="admin-row-notice"/);
    assert.match(screen, /data-fading=\{notice\.fading\}/);
    // The sentence is built from two template literals, so match each.
    assert.match(flat, /\$\{editing\.displayName\} is now/);
    assert.match(flat, /\$\{roleLabels\(next, rolesById\)\.join\(", "\)\}\./);
  });

  it("removes the confirmation rather than leaving it invisible", () => {
    assert.match(screen, /setTimeout\(\s*\(\) => setRowNotice\(null\), 600\)|setRowNotice\(null\), 600\)/);
  });

  /*
   * The asymmetry the brief asks for: a confirmation times out, an error
   * does not. An error is the only record that a change failed.
   */
  it("leaves errors up until they are dismissed", () => {
    assert.match(screen, /onClick=\{\(\) => setTeamError\(""\)\}/);
    assert.match(screen, /aria-label="Dismiss this error"/);
    assert.equal(
      /setTeamError\(""\), \d+\)/.test(screen),
      false,
      "an error is on a timer, so it can disappear before it is read",
    );
  });
});

/*
 * The row actions, behind one ⋯ trigger.
 *
 * The dashboard's own lists have had this menu all along; the team list was
 * the one screen still spelling its actions out as two buttons in a 56px
 * column. These assertions hold it to the same shape as Sponsor enquiries,
 * which is the screen it sits next to.
 */
describe("the team row's ⋯ menu", () => {
  const flat = screen.replace(/\s+/g, " ");
  const dashboard = read("..", "src", "app", "EventRegistrationsDashboard.tsx");

  it("is the same trigger as the dashboard's lists", () => {
    const trigger = "inline-grid h-8 w-8 place-items-center rounded-md " +
      "text-muted-foreground transition-colors hover:bg-muted " +
      "hover:text-foreground";
    assert.ok(flat.includes(trigger), "the ⋯ trigger is styled its own way");
    assert.ok(
      dashboard.replace(/\s+/g, " ").includes(trigger),
      "the dashboard's trigger has changed, so these two no longer match",
    );
    assert.match(flat, /<MoreHorizontal className="h-4 w-4" aria-hidden="true" \/>/);
  });

  it("is the same menu panel as the dashboard's lists", () => {
    const panel = "min-w-[8rem] rounded-md border border-border bg-card " +
      "p-1 text-foreground shadow-md";
    assert.ok(flat.includes(panel), "the menu panel is styled its own way");
    assert.ok(
      dashboard.replace(/\s+/g, " ").includes(panel),
      "the dashboard's panel has changed, so these two no longer match",
    );
  });

  it("names the member it acts on", () => {
    assert.match(
      flat,
      /aria-label=\{`Actions for \$\{member\.displayName \|\| member\.email\}`\}/,
    );
  });

  it("still opens the inline editor, and still says so to a screen reader", () => {
    assert.match(flat, /onSelect=\{\(\) => isOpen \? setEditing\(null\) : startEditing\(member\)\}/);
    assert.match(flat, /aria-controls=\{isOpen \? `edit-roles-\$\{member\.id\}` : undefined\}/);
  });

  /*
   * Disabled rather than absent: a Remove that vanishes for the last
   * superadmin looks like a list that forgot the action, and the reason is
   * the whole point of showing it.
   */
  it("shows a blocked Remove disabled, with a short reason", () => {
    assert.match(flat, /disabled=\{cannotRemove !== "" \|\| busyMember === member\.id\}/);
    assert.match(flat, /\{removalBlockerShort\(member\)\}/);
    assert.match(flat, /className="admin-menu-item-note"/);
    for (const reason of [
      "Not allowed",
      "Your own account",
      "Superadmins only",
      "The last superadmin",
    ]) {
      assert.ok(
        flat.includes(`return "${reason}"`),
        `the short reason "${reason}" is gone`,
      );
    }
  });

  /*
   * Each short reason answers a branch of the sentence-length blocker it
   * stands in for, so the two cannot drift into disagreeing about whether a
   * member may be removed at all.
   */
  it("keeps a short reason for every long one", () => {
    const branches = (body) => (body.match(/return "/g) || []).length;
    const longBody = /const removalBlocker = \(member: TeamMember\): string => \{([\s\S]*?)\n  \};/
      .exec(screen);
    const shortBody = /const removalBlockerShort = \(member: TeamMember\): string => \{([\s\S]*?)\n  \};/
      .exec(screen);
    assert.ok(longBody && shortBody, "one of the two blockers is gone");
    assert.equal(branches(shortBody[1]), branches(longBody[1]));
  });

  it("does not let a menu click reach the row", () => {
    assert.match(flat, /onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
  });
});

/*
 * The two compactness rules that live in CSS rather than in the markup.
 */
describe("the team list's measurements", () => {
  const css = read("..", "src", "app", "components", "admin", "TeamAndRoles.css");
  const flatCss = css.replace(/\s+/g, " ");
  const flat = screen.replace(/\s+/g, " ");

  it("sets the row height outright, at 48px", () => {
    assert.match(flatCss, /\.admin-data-table\.admin-team-table td \{ height: 48px;/);
  });

  /*
   * A bare .admin-team-table td ties with .admin-data-table td, so which one
   * won came down to stylesheet order. Both rules name both classes.
   */
  it("outranks the shared table rule rather than tying with it", () => {
    // Comments stripped first: this file's own prose explains the tie it is
    // avoiding, and names the selector to do it.
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(
      /(^|[^.\w])\.admin-team-table td/.test(rules),
      false,
      "a team-table cell rule is back to tying with the shared one",
    );
  });

  it("lets an expanded editor be taller than a row", () => {
    assert.match(
      flatCss,
      /\.admin-data-table\.admin-team-table \.admin-team-subrow > td \{ height: auto;/,
    );
  });

  it("truncates a long email, with the whole of it on hover", () => {
    assert.match(flat, /<span className="admin-cell-truncate" title=\{member\.email\}>/);
    const shared = read("..", "src", "app", "AdminReportsView.css");
    assert.match(shared, /\.admin-cell-truncate \{[^}]*text-overflow: ellipsis/);
  });
});

/*
 * "N permissions" under every role name, in both editors.
 *
 * One helper draws the checkbox list for "Add a team member" and for the
 * inline editor, so this is asserted once.
 */
describe("the role checkboxes", () => {
  const flat = screen.replace(/\s+/g, " ");

  it("no longer counts the permissions behind each role", () => {
    assert.equal(
      /role\.permissions\.length/.test(screen),
      false,
      "the permission count is back under the role names",
    );
    assert.equal(
      /"permission" : "permissions"|permissions"\}/.test(flat),
      false,
      "the permission count's wording is still being rendered",
    );
  });

  /*
   * The note element is display:block, so rendering an empty one would leave
   * exactly the gap the count used to fill.
   */
  it("leaves no gap where the count was", () => {
    assert.match(
      flat,
      /\{blocker && \( <span className="admin-role-choice-note">\{blocker\}<\/span> \)\}/,
    );
  });

  it("still says why a role cannot be given", () => {
    assert.match(screen, /const blocker = roleChoiceBlocker\(role\.id\);/);
    assert.match(
      screen,
      /"Only someone who can manage superadmins may grant this role\."/,
    );
  });

  it("is still the one helper both editors use", () => {
    assert.match(screen, /const renderRoleChoices = \(/);
    assert.match(screen, /\{renderRoleChoices\(newRoles, setNewRoles, "new-member"\)\}/);
    assert.match(
      screen,
      /\{renderRoleChoices\(editRoles, setEditRoles, `edit-member-\$\{member\.id\}`\)\}/,
    );
    const calls = [...screen.matchAll(/renderRoleChoices\(/g)];
    assert.equal(calls.length, 2, "a third caller would need its own check");
  });
});

/*
 * The activity log, reached by the button in the heading rather than by the
 * tab that is hidden.
 */
describe("the activity log panel", () => {
  const flat = screen.replace(/\s+/g, " ");
  const auditTab = read(
    "..", "src", "app", "components", "admin", "AuditLogTab.tsx");
  const dashboard = read("..", "src", "app", "EventRegistrationsDashboard.tsx");

  it("puts the button on the heading's own line, at the far end", () => {
    assert.match(
      flat,
      /<div className="flex items-center justify-between gap-4"> <h3 id="settings-team-heading"/,
    );
    assert.match(flat, /className="admin-secondary-button admin-activity-button"/);
    assert.match(flat, /<History className="h-4 w-4" aria-hidden="true" \/>/);
  });

  /*
   * The label goes on a phone and the aria-label does not, so the button is
   * still called something to a screen reader at every width.
   */
  it("is icon-only on a phone, and still named", () => {
    assert.match(flat, /aria-label="Activity log"/);
    assert.match(flat, /<span className="hidden sm:inline">Activity log<\/span>/);
    const css = read(
      "..", "src", "app", "components", "admin", "TeamAndRoles.css");
    assert.match(
      css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " "),
      /@media \(max-width: 639px\) \{ \.admin-secondary-button\.admin-activity-button/,
    );
  });

  it("opens a panel from the right, which brings its own ✕ and Escape", () => {
    assert.match(flat, /<Sheet open=\{isActivityOpen\} onOpenChange=\{setIsActivityOpen\}>/);
    assert.match(flat, /side="right"/);
    const sheet = read("..", "src", "app", "components", "ui", "sheet.tsx");
    assert.match(sheet, /SheetPrimitive\.Close/, "the sheet no longer has a ✕");
    assert.match(sheet, /<span className="sr-only">Close<\/span>/);
  });

  /*
   * The inline role editor listens for Escape too. Without the guard one
   * press would close the panel and discard an open editor behind it.
   */
  it("does not let Escape close the panel and an open editor at once", () => {
    assert.match(flat, /if \(!editing \|\| isActivityOpen\) return undefined;/);
  });

  it("reuses the audit component rather than building a second one", () => {
    const uses = [...screen.matchAll(/<AuditLogTab/g)];
    assert.equal(uses.length, 2, "the panel and the hidden tab should be the only two");
    // Both given the same three props from the same state.
    for (const prop of [
      "entries={entries}",
      "isLoading={isLoadingAudit}",
      "error={auditError}",
    ]) {
      assert.equal(
        [...flat.matchAll(new RegExp(prop.replace(/[{}]/g, "\\$&"), "g"))].length,
        2,
        `the two AuditLogTab call sites disagree about ${prop}`,
      );
    }
  });

  it("reuses the one server function, and fetches only when opened", () => {
    assert.match(screen, /listTeamAuditLog\(\{\}\)/);
    assert.match(flat, /if \(isActivityOpen \|\| tab === "audit"\) void loadAudit\(\);/);
    assert.equal(
      /listTeamAuditLog/.test(auditTab),
      false,
      "AuditLogTab fetches for itself instead of being given its entries",
    );
  });

  /*
   * team.view is what listTeamAuditLog checks, and its catalogue summary says
   * so: "See the team list, the roles and the audit log". The button is gated
   * on the same permission, passed in rather than assumed.
   */
  it("shows the button only to somebody the server would serve", () => {
    assert.match(flat, /\{canViewAuditLog && \(/);
    assert.match(dashboard, /canViewAuditLog=\{may\("team\.view"\)\}/);
    assert.match(
      server,
      /await requirePermission\(request\.auth\?\.uid, "team\.view", TEAM_VIEW_MESSAGES\);/,
      "the server no longer checks team.view for the log",
    );
    const entry = PERMISSION_CATALOGUE.find((item) => item.name === "team.view");
    assert.ok(entry, "team.view has left the catalogue");
    assert.match(entry.summary, /audit log/);
  });

  it("is hidden from every role that does not hold team.view", () => {
    const expected = {
      "superadmin": true,
      "staff-legacy": true,
      "race-coordinator": false,
      "finance": false,
      "scholarship-officer": false,
      "viewer": false,
    };
    for (const [roleId, shows] of Object.entries(expected)) {
      const role = BUILT_IN_ROLES[roleId];
      assert.ok(role, `the ${roleId} role is gone`);
      const held = new Set(role.permissions);
      const may = held.has("*") || held.has("team.view");
      assert.equal(may, shows, `${roleId} sees the Activity log button: ${may}`);
    }
  });

  it("keeps both tabs hidden, so the button is the only way in", () => {
    assert.match(screen, /const SHOW_ROLES_AND_AUDIT_TABS = false;/);
  });
});

/*
 * What one entry reads as.
 */
describe("an activity log entry", () => {
  const auditTab = read(
    "..", "src", "app", "components", "admin", "AuditLogTab.tsx");
  const flat = auditTab.replace(/\s+/g, " ");

  it("is the sentence the server wrote, then the time", () => {
    assert.match(flat, /\{sentenceFor\(entry\)\} <span className="admin-audit-when"> \{" · "\}/);
    assert.match(flat, /<time dateTime=\{entry\.at \|\| undefined\}> \{formatAuditTime\(entry\.at\)\}/);
  });

  /*
   * The sentence is built on the server at the time of the change, so a role
   * since renamed still reads correctly. Nothing here rewrites it.
   */
  it("does not rewrite the stored sentence, only its full stop", () => {
    assert.match(auditTab, /return summary\.replace\(\/\\\.\$\/, ""\);/);
  });

  it("no longer repeats the action above the sentence", () => {
    assert.equal(
      /admin-audit-action|admin-audit-meta/.test(auditTab),
      false,
      "the action label row is back over every entry",
    );
  });

  /*
   * Removing that row left ACTION_LABELS as the fallback for an entry with
   * no sentence, which is what keeps a dotted id off the screen - the thing
   * "names every action the audit log can record" above is checking.
   */
  it("still has a name for an entry that has no sentence", () => {
    assert.match(auditTab, /const ACTION_LABELS: Record<string, string> = \{/);
    assert.match(auditTab, /return ACTION_LABELS\[entry\.action\] \?\? entry\.action;/);
  });

  it("is newest first, which the server orders", () => {
    assert.match(server, /\.collection\("auditLog"\)\.orderBy\("at", "desc"\)/);
  });
});
