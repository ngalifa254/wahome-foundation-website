const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  planAdminRoleMigration,
  checkExpectedSuperadmins,
  migrationUpdateFor,
} = require("../lib/adminRoleMigration.js");
const {resolvePermissions} = require("../lib/permissions.js");

/*
 * What the migration dry run would print, proved against a synthetic team.
 *
 * The real list can only come from running the script against a project, which
 * this suite deliberately cannot do. What it can prove is the rules: that
 * superadmin records and only superadmin records land in the superadmin group,
 * that everyone else lands in staff-legacy, that a role nobody recognizes is
 * left strictly alone, that a missing email is filled from Firebase Auth and a
 * present one never overwritten, and that the superadmin check matches on uid
 * and notices both a missing account and an extra one.
 *
 * The uids below are shaped like the real ones but are not them.
 */

const WILSON = "AK2Ss4JXx3OPaOUcnRg8QMBxGBj0";
const GEORGE = "eIqfXf3azdRgwK9hD9LVJLvmePn0";
const WANJERI = "St78gEdQaxffmkIlp3p6Z5l8sxn0";

const EXPECTED = [
  {uid: WILSON, label: "wilson@example.test"},
  {uid: GEORGE, label: "george@example.test (George)"},
  {uid: WANJERI, label: "wanjeri@example.test (no email on the Firestore record)"},
];

const TEAM = [
  {id: WILSON, email: "wilson@example.test", displayName: "Wilson K", role: "superadmin"},
  {id: GEORGE, email: "george@example.test", displayName: "George N", role: "superadmin"},
  // The case that matters: a record created by hand, holding only a role.
  {id: WANJERI, role: "superadmin"},
  {id: "uid-cynthia", email: "cynthia@example.test", displayName: "Cynthia M", role: "staff"},
  {id: "uid-mary", email: "mary@example.test", role: "staff"},
  {id: "uid-already", email: "already@example.test", displayName: "Al Ready", role: "staff", roles: ["staff-legacy"]},
];

const AUTH = new Map([
  [WILSON, {email: "wilson@example.test", displayName: "Wilson K"}],
  [GEORGE, {email: "george@example.test", displayName: "George N"}],
  [WANJERI, {email: "wanjeri@example.test", displayName: "W Wanjeri"}],
  ["uid-cynthia", {email: "cynthia@example.test", displayName: "Cynthia M"}],
  ["uid-mary", {email: "mary@example.test", displayName: "Mary W"}],
  ["uid-already", {email: "already@example.test", displayName: "Al Ready"}],
]);

describe("planning the roles migration", () => {
  const plan = planAdminRoleMigration(TEAM, AUTH);

  it("puts exactly the superadmin records in the superadmin group", () => {
    assert.deepEqual(
      plan.superadmins.map((entry) => entry.id),
      [WILSON, GEORGE, WANJERI],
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

  it("changes nobody's permissions, before or after", () => {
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

  it("marks a record that needs nothing as current", () => {
    const already = plan.entries.find((entry) => entry.id === "uid-already");
    assert.equal(already.status, "current");
    assert.equal(already.rolesStatus, "current");
    assert.deepEqual(already.fills, {});
    assert.equal(migrationUpdateFor(already), null);
  });
});

describe("filling in a missing email or name from Firebase Auth", () => {
  const plan = planAdminRoleMigration(TEAM, AUTH);

  it("fills both fields on a record that has neither", () => {
    const wanjeri = plan.entries.find((entry) => entry.id === WANJERI);
    assert.equal(wanjeri.email, "");
    assert.equal(wanjeri.displayName, "");
    assert.deepEqual(wanjeri.fills, {
      email: "wanjeri@example.test",
      displayName: "W Wanjeri",
    });
    assert.deepEqual(migrationUpdateFor(wanjeri), {
      roles: ["superadmin"],
      email: "wanjeri@example.test",
      displayName: "W Wanjeri",
    });
  });

  it("gives that record a label from Auth so the dry run can name it", () => {
    const wanjeri = plan.entries.find((entry) => entry.id === WANJERI);
    assert.equal(wanjeri.label, "wanjeri@example.test");
  });

  it("fills only the field that is missing", () => {
    // Mary has an email but no display name.
    const mary = plan.entries.find((entry) => entry.id === "uid-mary");
    assert.deepEqual(mary.fills, {displayName: "Mary W"});
    assert.deepEqual(migrationUpdateFor(mary), {
      roles: ["staff-legacy"],
      displayName: "Mary W",
    });
  });

  it("never overwrites a stored value with a different one from Auth", () => {
    const team = [{id: "uid-x", email: "stored@example.test", displayName: "Stored", role: "staff"}];
    const auth = new Map([["uid-x", {email: "other@example.test", displayName: "Other"}]]);
    const [entry] = planAdminRoleMigration(team, auth).entries;
    assert.deepEqual(entry.fills, {});
    assert.deepEqual(migrationUpdateFor(entry), {roles: ["staff-legacy"]});
  });

  it("writes a fill even when the roles array is already correct", () => {
    const team = [{id: "uid-y", role: "staff", roles: ["staff-legacy"]}];
    const auth = new Map([["uid-y", {email: "y@example.test", displayName: "Why"}]]);
    const plan = planAdminRoleMigration(team, auth);
    const [entry] = plan.entries;
    assert.equal(entry.rolesStatus, "current");
    assert.equal(entry.status, "change");
    assert.deepEqual(migrationUpdateFor(entry), {
      email: "y@example.test",
      displayName: "Why",
    });
    assert.deepEqual(plan.toFill.map((item) => item.id), ["uid-y"]);
  });

  it("ignores blank and missing Auth values", () => {
    const team = [
      {id: "uid-a", role: "staff"},
      {id: "uid-b", role: "staff"},
    ];
    const auth = new Map([
      ["uid-a", {email: "   ", displayName: null}],
      // uid-b is absent from Auth entirely.
    ]);
    const plan = planAdminRoleMigration(team, auth);
    for (const entry of plan.entries) {
      assert.deepEqual(entry.fills, {});
      assert.deepEqual(migrationUpdateFor(entry), {roles: ["staff-legacy"]});
    }
    assert.deepEqual(plan.toFill, []);
  });

  it("plans no fills at all when Auth could not be read", () => {
    const plan = planAdminRoleMigration(TEAM);
    assert.deepEqual(plan.toFill, []);
    // And the roles arrays are still planned, which is the point.
    assert.equal(plan.toChange.length, 5);
    const wanjeri = plan.entries.find((entry) => entry.id === WANJERI);
    assert.equal(wanjeri.label, "(no email or name, in Firestore or Firebase Auth)");
    assert.deepEqual(migrationUpdateFor(wanjeri), {roles: ["superadmin"]});
  });

  it("writes nothing at all to a record with an unrecognized role", () => {
    const team = [{id: "uid-odd", role: "viewer"}];
    const auth = new Map([["uid-odd", {email: "odd@example.test", displayName: "Odd"}]]);
    const plan = planAdminRoleMigration(team, auth);
    const [entry] = plan.entries;
    assert.equal(entry.status, "unrecognized");
    assert.deepEqual(entry.fills, {});
    assert.equal(migrationUpdateFor(entry), null);
    assert.deepEqual(plan.toChange, []);
    assert.deepEqual(plan.toFill, []);
    // Auth still supplies a label, so the dry run can name it.
    assert.equal(entry.label, "odd@example.test");
    assert.equal(resolvePermissions({role: "viewer"}).size, 0);
  });
});

describe("checking who the superadmins are, by uid", () => {
  it("passes when the three expected uids are the superadmins", () => {
    const check = checkExpectedSuperadmins(
      planAdminRoleMigration(TEAM, AUTH), EXPECTED);
    assert.equal(check.ok, true);
    assert.deepEqual(check.matched.map((item) => item.uid), [WILSON, GEORGE, WANJERI]);
    assert.deepEqual(check.missing, []);
    assert.deepEqual(check.unexpected, []);
  });

  it("passes for a record with no email, because the label is never matched", () => {
    // The whole reason for matching on uid: this record has nothing else.
    const check = checkExpectedSuperadmins(
      planAdminRoleMigration(TEAM), EXPECTED);
    assert.equal(check.ok, true);
    assert.ok(check.matched.some((item) => item.uid === WANJERI));
  });

  it("does not match on the email or the name", () => {
    /*
     * A record with the right email but a different uid is not one of the
     * three. Matching on anything but the uid would make a new account with a
     * familiar address pass this check.
     */
    const team = [
      {id: "uid-impostor", email: "wilson@example.test", displayName: "Wilson K", role: "superadmin"},
    ];
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team), EXPECTED);
    assert.equal(check.ok, false);
    assert.deepEqual(check.unexpected.map((entry) => entry.id), ["uid-impostor"]);
    assert.deepEqual(check.missing.map((item) => item.expected.uid), [WILSON, GEORGE, WANJERI]);
  });

  it("reports an expected superadmin with no admin document at all", () => {
    const team = TEAM.filter((record) => record.id !== GEORGE);
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team, AUTH), EXPECTED);
    assert.equal(check.ok, false);
    assert.deepEqual(check.missing, [
      {expected: EXPECTED[1], present: "absent"},
    ]);
  });

  it("reports an expected superadmin that holds another role", () => {
    const team = TEAM.map((record) => record.id === GEORGE ?
      {...record, role: "staff"} :
      record);
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team, AUTH), EXPECTED);
    assert.equal(check.ok, false);
    assert.equal(check.missing.length, 1);
    assert.equal(check.missing[0].present, "other-role");
    assert.equal(check.missing[0].actualRole, "staff");
    assert.equal(check.missing[0].expected.uid, GEORGE);
  });

  it("reports a superadmin nobody expected", () => {
    const team = [...TEAM, {
      id: "uid-stranger",
      email: "stranger@example.test",
      role: "superadmin",
    }];
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team, AUTH), EXPECTED);
    assert.equal(check.ok, false);
    assert.deepEqual(check.missing, []);
    assert.deepEqual(check.unexpected.map((entry) => entry.id), ["uid-stranger"]);
  });

  it("grants nothing by itself", () => {
    const team = [{id: "uid-stranger", email: "stranger@example.test", role: "superadmin"}];
    const check = checkExpectedSuperadmins(planAdminRoleMigration(team), EXPECTED);
    assert.equal(check.ok, false);
    // The record still resolves exactly as its role field says.
    assert.equal(resolvePermissions({role: "superadmin"}).size > 0, true);
  });
});
