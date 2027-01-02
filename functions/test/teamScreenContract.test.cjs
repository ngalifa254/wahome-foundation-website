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

  it("warns the last superadmin before they give the role up", () => {
    assert.match(screen, /You are the last superadmin\. Give someone else the role before/);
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
