const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {describe, it} = require("node:test");
const {
  BUILT_IN_ROLES,
  BUILT_IN_ROLE_IDS,
  PERMISSIONS,
  PERMISSION_CATALOGUE,
  SUPERADMIN_ONLY_PERMISSIONS,
  UNASSIGNED_BUILT_IN_ROLE_IDS,
  isBuiltInRoleId,
  isPermission,
  readRolePermissions,
  rolesForLegacyRole,
} = require("../lib/permissions.js");

/*
 * The catalogue itself: that it is well formed, and that the two roles which
 * existed before permissions were named still describe exactly what they used
 * to allow. The matrix in permissionMatrix.test.cjs proves the second claim
 * call site by call site; this file proves it in the aggregate, and guards the
 * shape of the list both apps read.
 */

describe("the permission catalogue", () => {
  it("names every permission once", () => {
    const seen = new Set();
    for (const entry of PERMISSION_CATALOGUE) {
      assert.equal(seen.has(entry.name), false, `${entry.name} is listed twice`);
      seen.add(entry.name);
    }
    assert.equal(PERMISSIONS.length, PERMISSION_CATALOGUE.length);
  });

  it("gives every permission an app and a summary", () => {
    for (const entry of PERMISSION_CATALOGUE) {
      assert.match(entry.name, /^[a-z]+(\.[a-z_]+)+$/,
        `${entry.name} is not a dotted resource.verb name`);
      assert.ok(
        entry.app === "website" || entry.app === "student-center" ||
          entry.app === "both",
        `${entry.name} belongs to no known app`);
      assert.ok(entry.summary.length > 0, `${entry.name} has no summary`);
    }
  });

  it("covers both apps", () => {
    const website = PERMISSION_CATALOGUE.filter((e) => e.app === "website");
    const studentCenter = PERMISSION_CATALOGUE.filter(
      (e) => e.app === "student-center");
    const both = PERMISSION_CATALOGUE.filter((e) => e.app === "both");
    /*
     * The two audits gave 36 website permissions and 31 for Student Center.
     * Since then resources.manage was split into resources.edit and
     * resources.delete, and phase 2 retired the five admins.* names for
     * managing the team in favour of Student Center's team.* three, which both
     * apps now check.
     */
    assert.equal(website.length, 31);
    assert.equal(studentCenter.length, 29);
    assert.equal(both.length, 3);
    assert.equal(PERMISSIONS.length, 63);
  });

  it("keeps one name for managing the team, not two", () => {
    /*
     * The dashboard and Student Center used to name the same three decisions
     * differently: admins.view against team.view, admins.create and
     * admins.remove against team.manage, and admins.create.superadmin with
     * admins.remove.superadmin against team.manage_superadmins. One Team &
     * roles screen now serves both apps, so one vocabulary does too. Bringing
     * either set back would mean two answers to the same question.
     */
    for (const retired of [
      "admins.view", "admins.create", "admins.remove",
      "admins.create.superadmin", "admins.remove.superadmin",
    ]) {
      assert.equal(isPermission(retired), false,
        `${retired} was retired in favour of a team.* permission`);
    }
    for (const kept of [
      "team.view", "team.manage", "team.manage_superadmins",
    ]) {
      assert.equal(isPermission(kept), true);
      const entry = PERMISSION_CATALOGUE.find((e) => e.name === kept);
      assert.equal(entry.app, "both", `${kept} must apply to both apps`);
    }
    // admins.self.view is a different question: what may I do, not who is on
    // the team. Every role holds it, so it stays.
    assert.equal(isPermission("admins.self.view"), true);
  });

  it("recognizes its own names and nothing else", () => {
    for (const name of PERMISSIONS) assert.equal(isPermission(name), true);
    for (const name of ["", "registrations", "registrations.view ", "nope.view", null, 7]) {
      assert.equal(isPermission(name), false, `${String(name)} should not be a permission`);
    }
  });

  it("keeps unknown names out of a stored role", () => {
    assert.deepEqual(
      readRolePermissions(["donations.view", "nope.view", "donations.view", 7]),
      ["donations.view"],
    );
    assert.deepEqual(readRolePermissions(undefined), []);
    assert.deepEqual(readRolePermissions("donations.view"), []);
  });
});

describe("the built-in roles", () => {
  it("defines six, four of them assigned to nobody", () => {
    assert.deepEqual([...BUILT_IN_ROLE_IDS], [
      "superadmin",
      "staff-legacy",
      "race-coordinator",
      "finance",
      "scholarship-officer",
      "viewer",
    ]);
    assert.deepEqual([...UNASSIGNED_BUILT_IN_ROLE_IDS], [
      "race-coordinator",
      "finance",
      "scholarship-officer",
      "viewer",
    ]);
    for (const roleId of BUILT_IN_ROLE_IDS) {
      assert.equal(isBuiltInRoleId(roleId), true);
    }
    for (const roleId of ["", "staff", "superadmin ", "toString", null]) {
      assert.equal(isBuiltInRoleId(roleId), false,
        `${String(roleId)} should not be a built-in role id`);
    }
  });

  it("gives each role a name, a description and only real permissions", () => {
    for (const roleId of BUILT_IN_ROLE_IDS) {
      const role = BUILT_IN_ROLES[roleId];
      assert.ok(role.name.length > 0, `${roleId} has no name`);
      assert.ok(role.description.length > 0, `${roleId} has no description`);
      assert.equal(role.builtIn, true, `${roleId} is not marked built in`);
      assert.ok(role.permissions.length > 0, `${roleId} grants nothing`);
      for (const permission of role.permissions) {
        assert.equal(isPermission(permission), true,
          `${roleId} grants ${permission}, which is not in the catalogue`);
      }
      assert.equal(new Set(role.permissions).size, role.permissions.length,
        `${roleId} lists a permission twice`);
    }
  });

  it("gives superadmin everything", () => {
    assert.equal(BUILT_IN_ROLES.superadmin.permissions.length, PERMISSIONS.length);
    const held = new Set(BUILT_IN_ROLES.superadmin.permissions);
    for (const permission of PERMISSIONS) assert.equal(held.has(permission), true);
  });

  it("withholds twelve powers from staff-legacy and no others", () => {
    /*
     * This is the compatibility promise, stated once. The website audit's
     * section 5 says a staff account could do everything but grant or remove a
     * superadmin. The nine Student Center names after them are newer than that
     * audit: scholar-app put every single-record delete, archiving a scholar,
     * the programme settings and the scoring weights behind the superadmin
     * role, so "bulk delete, clear-all and superadmin membership" no longer
     * describes the difference between its roles.
     *
     * If a permission is added to the catalogue later, this assertion fails
     * and forces a decision about whether staff-legacy should hold it, rather
     * than widening a compatibility role by accident.
     */
    assert.deepEqual([...SUPERADMIN_ONLY_PERMISSIONS], [
      "applicants.delete",
      "applicants.purge",
      "scholars.archive",
      "scholars.delete",
      "beneficiaries.delete",
      "resources.delete",
      "settings.edit",
      "scoring.edit",
      "scoring.recompute",
      "records.bulk_delete",
      "team.manage",
      "team.manage_superadmins",
    ]);

    const staff = new Set(BUILT_IN_ROLES["staff-legacy"].permissions);
    assert.equal(staff.size, 51);
    const missing = PERMISSIONS.filter((permission) => !staff.has(permission));
    assert.deepEqual(missing, [...SUPERADMIN_ONLY_PERMISSIONS]);
  });

  it("withholds every Student Center delete from staff-legacy", () => {
    /*
     * Stated separately from the list above, because this is the property that
     * matters rather than the spelling of it: scholar-app refuses all of these
     * to a staff account, and a staff-legacy that granted one would hand it
     * back the moment an account was migrated.
     */
    const staff = new Set(BUILT_IN_ROLES["staff-legacy"].permissions);
    const destructive = PERMISSION_CATALOGUE.filter((entry) =>
      entry.app === "student-center" &&
      entry.name !== "documents.delete" &&
      (entry.name.endsWith(".delete") || entry.name === "scholars.archive" ||
        entry.name === "applicants.purge"));
    assert.equal(destructive.length, 6);
    for (const entry of destructive) {
      assert.equal(staff.has(entry.name), false,
        `staff-legacy holds ${entry.name}, which Student Center refuses staff`);
    }
    // documents.delete is the exception, and deliberate: detaching a document
    // is a staff action in Student Center and always has been.
    assert.equal(staff.has("documents.delete"), true);
  });

  it("keeps the new roles inside staff-legacy, so none of them widens anything", () => {
    const staff = new Set(BUILT_IN_ROLES["staff-legacy"].permissions);
    for (const roleId of UNASSIGNED_BUILT_IN_ROLE_IDS) {
      for (const permission of BUILT_IN_ROLES[roleId].permissions) {
        assert.equal(staff.has(permission), true,
          `${roleId} grants ${permission}, which staff-legacy does not hold`);
      }
    }
  });

  it("lets every role ask the server who it is", () => {
    // Without admins.self.view the dashboard shell cannot finish loading.
    for (const roleId of BUILT_IN_ROLE_IDS) {
      assert.ok(BUILT_IN_ROLES[roleId].permissions.includes("admins.self.view"),
        `${roleId} cannot read its own access`);
    }
  });

  it("keeps the viewer read-only and export-free", () => {
    const viewer = BUILT_IN_ROLES.viewer.permissions;
    const exports = PERMISSIONS.filter((name) => name.endsWith(".export"));
    assert.ok(exports.length > 0);
    for (const permission of exports) {
      assert.equal(viewer.includes(permission), false,
        `viewer must not hold ${permission}`);
    }
    for (const permission of viewer) {
      assert.ok(
        permission.endsWith(".view") || permission === "admins.self.view",
        `viewer holds ${permission}, which is not a read`);
    }
  });

  it("lets the scholarship officer export, bulk-edit and detach documents", () => {
    const officer = BUILT_IN_ROLES["scholarship-officer"].permissions;
    for (const permission of [
      "records.export", "records.bulk_edit", "documents.delete",
    ]) {
      assert.equal(officer.includes(permission), true,
        `scholarship-officer should hold ${permission}`);
    }
    /*
     * records.bulk_edit without records.bulk_delete is the whole point of
     * splitting them: a multi-row status change is a day's work, a
     * multi-row delete is not. And bulk_delete would be inert here anyway,
     * since it is required in addition to the per-collection delete.
     */
    assert.equal(officer.includes("records.bulk_delete"), false);
  });

  it("keeps the scholarship officer away from the deletes that lose a record", () => {
    const officer = BUILT_IN_ROLES["scholarship-officer"].permissions;
    /*
     * documents.delete is not in this list. Detaching a wrong file is undone
     * by uploading the right one; deleting an applicant is not undone at all.
     */
    for (const permission of [
      "applicants.delete", "applicants.purge",
      "scholars.delete", "scholars.archive",
      "beneficiaries.delete", "resources.delete",
      "records.bulk_delete",
      "scoring.edit", "scoring.recompute",
      "settings.edit", "team.view", "team.manage",
      "team.manage_superadmins",
    ]) {
      assert.equal(officer.includes(permission), false,
        `scholarship-officer must not hold ${permission}`);
    }
    // And nothing at all on the website beyond reading its own access.
    const websiteNames = new Set(PERMISSION_CATALOGUE
      .filter((entry) => entry.app === "website")
      .map((entry) => entry.name));
    const onWebsite = officer.filter((permission) => websiteNames.has(permission));
    assert.deepEqual(onWebsite, ["admins.self.view"]);
  });

  it("keeps race-coordinator and finance to their own side of the money", () => {
    const coordinator = BUILT_IN_ROLES["race-coordinator"].permissions;
    const finance = BUILT_IN_ROLES.finance.permissions;

    // The coordinator confirms M-Pesa by hand and never touches PayPal
    // reconciliation or the webhook, nor any donation or report.
    assert.ok(coordinator.includes("payments.confirm"));
    for (const permission of [
      "payments.paypal.reconcile", "payments.paypal.configure",
      "donations.view", "reports.donations.view",
      "team.view", "team.manage", "team.manage_superadmins",
    ]) {
      assert.equal(coordinator.includes(permission), false,
        `race-coordinator must not hold ${permission}`);
    }

    // Finance reconciles and reports, and cannot change a registration.
    assert.ok(finance.includes("payments.paypal.reconcile"));
    assert.ok(finance.includes("reports.donations.view"));
    for (const permission of [
      "registrations.cancel", "registrations.export",
      "registrations.groups.edit", "registrations.groups.cancel",
      "payments.paypal.configure", "payments.rail.switch",
      "sponsors.edit", "sponsors.delete",
    ]) {
      assert.equal(finance.includes(permission), false,
        `finance must not hold ${permission}`);
    }

    // Neither of them reaches Student Center.
    const studentCenter = new Set(PERMISSION_CATALOGUE
      .filter((entry) => entry.app === "student-center")
      .map((entry) => entry.name));
    for (const [roleId, permissions] of [["race-coordinator", coordinator], ["finance", finance]]) {
      for (const permission of permissions) {
        assert.equal(studentCenter.has(permission), false,
          `${roleId} must not hold the Student Center permission ${permission}`);
      }
    }
  });
});

describe("docs/rbac-permissions.md", () => {
  /*
   * The document is written from the catalogue, so it can go stale silently.
   * These checks are the cheapest way to notice: that every permission is
   * documented, that nothing is documented which does not exist, and that the
   * role sizes the prose quotes are the real ones.
   */
  const doc = fs.readFileSync(
    path.join(__dirname, "..", "..", "docs", "rbac-permissions.md"),
    "utf8",
  );

  it("documents every permission in the catalogue", () => {
    for (const permission of PERMISSIONS) {
      assert.ok(doc.includes(`\`${permission}\``),
        `${permission} is missing from docs/rbac-permissions.md`);
    }
  });

  /*
   * The names phase 2 retired. The document explains the retirement, so it
   * names them on purpose, and they are listed here rather than exempted by a
   * looser pattern: each one is asserted to be gone from the catalogue too, so
   * this list cannot quietly become a way to document a permission that still
   * exists under another name.
   */
  const RETIRED = [
    "admins.view",
    "admins.create",
    "admins.remove",
    "admins.create.superadmin",
    "admins.remove.superadmin",
    "resources.manage",
  ];

  it("documents no permission that does not exist", () => {
    for (const name of RETIRED) {
      assert.equal(isPermission(name), false,
        `${name} is in the catalogue, so it is not retired and the ` +
        "document should not describe it as such");
    }
    const quoted = doc.match(/`[a-z]+(?:\.[a-z_]+)+`/g) ?? [];
    const names = new Set(quoted.map((value) => value.slice(1, -1)));
    for (const name of names) {
      // Field names and file paths are quoted the same way; only check the
      // ones shaped like a permission in the catalogue's namespaces.
      const namespace = name.split(".")[0];
      const known = new Set(PERMISSION_CATALOGUE.map((e) => e.name.split(".")[0]));
      if (!known.has(namespace)) continue;
      if (RETIRED.includes(name)) continue;
      assert.equal(isPermission(name), true,
        `docs/rbac-permissions.md names ${name}, which is not in the catalogue`);
    }
  });

  it("quotes the real size of every role", () => {
    for (const roleId of BUILT_IN_ROLE_IDS) {
      const role = BUILT_IN_ROLES[roleId];
      assert.ok(
        doc.includes(`| \`${roleId}\` | ${role.name} | ${role.permissions.length} |`),
        `the roles table does not list ${roleId} with ${role.permissions.length} permissions`,
      );
    }
  });
});

describe("translating the legacy role field", () => {
  it("maps the two known roles and refuses to guess at anything else", () => {
    assert.deepEqual(rolesForLegacyRole("superadmin"), ["superadmin"]);
    assert.deepEqual(rolesForLegacyRole("staff"), ["staff-legacy"]);
    for (const role of ["viewer", "", "Staff", "staff ", null, undefined, 7]) {
      assert.deepEqual(rolesForLegacyRole(role), [],
        `${String(role)} must not be translated into a role`);
    }
  });
});
