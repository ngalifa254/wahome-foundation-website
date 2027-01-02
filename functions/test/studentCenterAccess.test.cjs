const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  BUILT_IN_ROLES,
  BUILT_IN_ROLE_IDS,
  PERMISSION_CATALOGUE,
  STUDENT_CENTER_ENTRY_PERMISSIONS,
  hasStudentCenterAccess,
  isPermission,
} = require("../lib/permissions.js");

/*
 * Who has somewhere to go in Student Center.
 *
 * One helper answers it, and two places ask: the sidebar, which draws the
 * Student Center link, and the redirect, which sends an account with no
 * website views over to Student Center rather than leaving it on an empty
 * dashboard. Sending somebody with no Student Center list there would bounce
 * them straight back, so the two questions have to be the same question.
 */

describe("the Student Center entry permissions", () => {
  it("are all real names from the catalogue", () => {
    for (const name of STUDENT_CENTER_ENTRY_PERMISSIONS) {
      assert.ok(isPermission(name), `${name} is not in the catalogue`);
    }
  });

  it("all belong to Student Center, not the website", () => {
    for (const name of STUDENT_CENTER_ENTRY_PERMISSIONS) {
      const entry = PERMISSION_CATALOGUE.find((item) => item.name === name);
      assert.equal(
        entry.app,
        "student-center",
        `${name} is a ${entry.app} permission, so it cannot open a ` +
        "Student Center list",
      );
    }
  });

  it("are the four lists a person can land on", () => {
    assert.deepEqual([...STUDENT_CENTER_ENTRY_PERMISSIONS], [
      "applicants.view",
      "scholars.view",
      "beneficiaries.view",
      "resources.view",
    ]);
  });

  /*
   * documents.view is held by roles that have no list to open: a document is
   * reached through the scholar it hangs off. Counting it would hand those
   * accounts a link to a place they cannot enter.
   */
  it("leave out the permissions that open no list of their own", () => {
    assert.ok(!STUDENT_CENTER_ENTRY_PERMISSIONS.includes("documents.view"));
    assert.ok(!STUDENT_CENTER_ENTRY_PERMISSIONS.includes("settings.view"));
  });
});

describe("hasStudentCenterAccess", () => {
  it("is false for an account with nothing", () => {
    assert.equal(hasStudentCenterAccess([]), false);
    assert.equal(hasStudentCenterAccess(new Set()), false);
  });

  it("is true on any single entry permission, and only those", () => {
    for (const name of STUDENT_CENTER_ENTRY_PERMISSIONS) {
      assert.equal(hasStudentCenterAccess([name]), true, name);
    }
    assert.equal(hasStudentCenterAccess(["documents.view"]), false);
    assert.equal(hasStudentCenterAccess(["registrations.view"]), false);
    assert.equal(hasStudentCenterAccess(["team.view", "donations.view"]), false);
  });

  it("takes a Set or any iterable", () => {
    assert.equal(hasStudentCenterAccess(new Set(["scholars.view"])), true);
    assert.equal(hasStudentCenterAccess(["a", "scholars.view"]), true);
  });
});

/*
 * The table the brief asks for, role by role. Race coordinator and finance
 * are the two that must come out false: they run the race and the money, and
 * neither opens a Student Center list, so neither gets the link nor the
 * redirect.
 */
describe("Student Center access per built-in role", () => {
  const expected = {
    "superadmin": true,
    "staff-legacy": true,
    "race-coordinator": false,
    "finance": false,
    "scholarship-officer": true,
    "viewer": true,
  };

  it("covers every built-in role, so a new one cannot be forgotten", () => {
    assert.deepEqual(
      Object.keys(expected).sort(),
      [...BUILT_IN_ROLE_IDS].sort(),
    );
  });

  for (const [roleId, wanted] of Object.entries(expected)) {
    it(`${roleId} ${wanted ? "reaches" : "does not reach"} Student Center`, () => {
      assert.equal(
        hasStudentCenterAccess(BUILT_IN_ROLES[roleId].permissions),
        wanted,
      );
    });
  }
});

describe("the staff role's label", () => {
  it("reads Staff, with no parenthetical", () => {
    assert.equal(BUILT_IN_ROLES["staff-legacy"].name, "Staff");
  });

  /*
   * The id is written into admins/{uid}.roles and roles/{roleId}, so renaming
   * it would strand everyone holding it. The rename was the label alone.
   */
  it("keeps the staff-legacy id and its permissions", () => {
    assert.ok(BUILT_IN_ROLE_IDS.includes("staff-legacy"));
    assert.ok(BUILT_IN_ROLES["staff-legacy"].permissions.length > 0);
    assert.ok(BUILT_IN_ROLES["staff-legacy"].builtIn);
  });
});
