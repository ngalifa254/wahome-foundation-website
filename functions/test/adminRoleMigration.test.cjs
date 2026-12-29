const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  planAdminRoleMigration,
  checkExpectedSuperadmins,
} = require("../lib/adminRoleMigration.js");
const {resolvePermissions} = require("../lib/permissions.js");

/*
 * What the migration dry run would print, proved against a synthetic team.
 *
 * The real list can only come from running the script against a project, which
 * this suite deliberately cannot do. What it can prove is the grouping rule:
 * that superadmin records and only superadmin records land in the superadmin
 * group, that everyone else lands in staff-legacy, that a role nobody
 * recognizes is left alone, and that the expected-superadmin check notices
 * both a missing name and an extra one.
 */

const EXPECTED = ["george", "wilson", "wwanjeri@gmail.com"];

const TEAM = [
  {id: "uid-george", email: "george@example.test", displayName: "George N", role: "superadmin"},
  {id: "uid-wilson", email: "wilson@example.test", displayName: "Wilson K", role: "superadmin"},
  {id: "uid-wanjeri", email: "wwanjeri@gmail.com", displayName: "W Wanjeri", role: "superadmin"},
  {id: "uid-cynthia", email: "cynthia@example.test", displayName: "Cynthia", role: "staff"},
  {id: "uid-mary", email: "mary@example.test", role: "staff"},
  {id: "uid-already", email: "already@example.test", role: "staff", roles: ["staff-legacy"]},
];

describe("planning the roles migration", () => {
  const plan = planAdminRoleMigration(TEAM);

  it("puts exactly the superadmin records in the superadmin group", () => {
    assert.deepEqual(
      plan.superadmins.map((entry) => entry.id),
      ["uid-george", "uid-wilson", "uid-wanjeri"],
    );
    for (const entry of plan.superadmins) {
      assert.deepEqual([...entry.wantedRoles], ["superadmin"]);
    }
  });

  it("puts everyone else in staff-legacy", () => {
    assert.deepEqual(
      plan.staffLegacy.map((entry) => entry.id),
      ["uid-cynthia", "uid-mary", "uid-already"],
    );
    for (const entry of plan.staffLegacy) {
      assert.deepEqual([...entry.wantedRoles], ["staff-legacy"]);
    }
  });

  it("leaves the role field alone for every record", () => {
    for (const entry of plan.entries) {
      const original = TEAM.find((record) => record.id === entry.id);
      assert.equal(entry.currentRole, original.role);
    }
  });

  it("marks a record that already holds the right roles as current", () => {
    const already = plan.entries.find((entry) => entry.id === "uid-already");
    assert.equal(already.status, "current");
    assert.equal(plan.toChange.some((entry) => entry.id === "uid-already"), false);
    assert.equal(plan.toChange.length, 5);
  });

  it("falls back on the email when a record has no display name", () => {
    const mary = plan.entries.find((entry) => entry.id === "uid-mary");
    assert.equal(mary.label, "mary@example.test");
  });

  it("names a record that has neither an email nor a name", () => {
    const [entry] = planAdminRoleMigration([{id: "uid-bare", role: "staff"}]).entries;
    assert.equal(entry.label, "(no email or name on the record)");
  });

  it("leaves an unrecognized role untouched and grants it nothing", () => {
    const odd = planAdminRoleMigration([
      {id: "uid-odd", email: "odd@example.test", role: "viewer"},
      {id: "uid-none", email: "none@example.test"},
    ]);
    assert.equal(odd.unrecognized.length, 2);
    assert.equal(odd.toChange.length, 0);
    assert.equal(odd.superadmins.length, 0);
    assert.equal(odd.staffLegacy.length, 0);
    for (const entry of odd.unrecognized) {
      assert.deepEqual([...entry.wantedRoles], []);
      // And the resolver agrees: such an account can do nothing.
      assert.equal(resolvePermissions({role: entry.currentRole}).size, 0);
    }
  });

  it("changes nobody's permissions, before or after", () => {
    /*
     * The migration's whole claim. For each record, what it could do with the
     * role field alone must equal what it can do once the roles array is
     * written beside it.
     */
    for (const entry of plan.entries) {
      const before = resolvePermissions({role: entry.currentRole});
      const after = resolvePermissions({
        role: entry.currentRole,
        roles: entry.wantedRoles,
      });
      assert.deepEqual([...before].sort(), [...after].sort(),
        `${entry.label} would gain or lose permissions`);
    }
  });
});

describe("checking who the superadmins are", () => {
  it("passes when the three expected accounts are the superadmins", () => {
    const check = checkExpectedSuperadmins(planAdminRoleMigration(TEAM), EXPECTED);
    assert.equal(check.ok, true);
    assert.deepEqual(check.matched, EXPECTED);
    assert.deepEqual(check.missing, []);
    assert.deepEqual(check.unexpected, []);
  });

  it("matches on the email as well as the name", () => {
    const team = [
      {id: "a", email: "gnganga@example.test", displayName: "George", role: "superadmin"},
      {id: "b", email: "wilson@example.test", role: "superadmin"},
      {id: "c", email: "WWanjeri@Gmail.com", role: "superadmin"},
    ];
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team), EXPECTED);
    assert.equal(check.ok, true, JSON.stringify(check));
  });

  it("reports an expected superadmin that is missing", () => {
    const team = TEAM.filter((record) => record.id !== "uid-wilson");
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team), EXPECTED);
    assert.equal(check.ok, false);
    assert.deepEqual(check.missing, ["wilson"]);
    assert.deepEqual(check.unexpected, []);
  });

  it("reports a superadmin nobody expected", () => {
    const team = [...TEAM, {
      id: "uid-stranger",
      email: "stranger@example.test",
      role: "superadmin",
    }];
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team), EXPECTED);
    assert.equal(check.ok, false);
    assert.deepEqual(check.missing, []);
    assert.deepEqual(check.unexpected.map((entry) => entry.id), ["uid-stranger"]);
  });

  it("notices when a superadmin was demoted to staff behind the script's back", () => {
    // Wilson is staff here, so the expected list no longer holds.
    const team = TEAM.map((record) => record.id === "uid-wilson" ?
      {...record, role: "staff"} :
      record);
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team), EXPECTED);
    assert.equal(check.ok, false);
    assert.deepEqual(check.missing, ["wilson"]);
  });

  it("grants nothing by itself", () => {
    /*
     * The check only ever reports. A record it calls unexpected still resolves
     * exactly as its role field says, and a missing one is not conjured up.
     */
    const team = [{id: "uid-stranger", email: "stranger@example.test", role: "superadmin"}];
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team), EXPECTED);
    assert.equal(check.ok, false);
    assert.equal(resolvePermissions({role: "superadmin"}).size > 0, true);
  });
});
