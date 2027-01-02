const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {describe, it} = require("node:test");
const {PERMISSION_GROUPS} = require("../lib/permissionGroups.js");
const {PERMISSIONS} = require("../lib/permissions.js");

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
    assert.match(flat, /Edit roles <\/button>|Edit roles<\/button>/);
    assert.match(flat, /Remove <\/button>|"Remove"\}/);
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
