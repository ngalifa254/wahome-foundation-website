const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  MAX_ROLE_DESCRIPTION_LENGTH,
  MAX_ROLE_ID_LENGTH,
  MAX_ROLE_NAME_LENGTH,
  roleIdBlocker,
  safeRoleId,
  validateCustomRole,
} = require("../lib/customRoles.js");
const {BUILT_IN_ROLE_IDS, PERMISSIONS} = require("../lib/permissions.js");

const MAY_MANAGE = {actorMayManageSuperadmins: true};
const MAY_NOT = {actorMayManageSuperadmins: false};

describe("turning a role name into a document id", () => {
  it("lowercases and hyphenates", () => {
    assert.equal(safeRoleId("Race coordinator"), "race-coordinator");
    assert.equal(safeRoleId("Finance (2026)"), "finance-2026");
    assert.equal(safeRoleId("  Trailing  spaces  "), "trailing-spaces");
    assert.equal(safeRoleId("Comms & PR"), "comms-pr");
  });

  it("collapses runs of separators and trims them off the ends", () => {
    assert.equal(safeRoleId("--a---b--"), "a-b");
    assert.equal(safeRoleId("!!! Fundraising !!!"), "fundraising");
  });

  it("gives an empty id for a name with nothing usable in it", () => {
    for (const name of ["", "   ", "!!!", "---", "·"]) {
      assert.equal(safeRoleId(name), "",
        `${JSON.stringify(name)} should produce no id`);
    }
  });

  it("cuts a long name on a hyphen boundary, never leaving a trailing one", () => {
    const id = safeRoleId("a".repeat(30) + " " + "b".repeat(30));
    assert.ok(id.length <= MAX_ROLE_ID_LENGTH);
    assert.equal(id.endsWith("-"), false);
    // The cut lands exactly on the separator between the two words.
    assert.equal(safeRoleId("a".repeat(MAX_ROLE_ID_LENGTH) + " tail"),
      "a".repeat(MAX_ROLE_ID_LENGTH));
  });

  it("never produces an id that is unsafe as a document path", () => {
    /*
     * The only reason roleIdBlocker should ever refuse something safeRoleId
     * produced is a collision with a built-in role - which is a decision, not
     * a malformed id, and is asserted on its own below.
     */
    for (const name of [
      "Race coordinator", "Finance (2026)", "Comms & PR", "A B C",
      "a".repeat(80), "ümlaut team", "2026 cohort", "../../admins",
      "__proto__", "..", "roles/finance", "Staff (legacy)",
    ]) {
      const id = safeRoleId(name);
      if (id === "") continue;
      const blocker = roleIdBlocker(id);
      if (blocker === null) continue;
      assert.match(blocker, /is a built-in role/,
        `safeRoleId produced ${id} from ${JSON.stringify(name)}, which is ` +
        `refused as malformed: ${blocker}`);
    }
  });
});

describe("checking a role id", () => {
  it("accepts a plain hyphenated id", () => {
    for (const id of ["fundraising", "comms-pr", "cohort-2026", "a"]) {
      assert.equal(roleIdBlocker(id), null, `${id} should be allowed`);
    }
  });

  it("refuses an id that is not usable text", () => {
    for (const value of [undefined, null, "", "   ", 7, {}, []]) {
      assert.equal(roleIdBlocker(value), "Choose a role.");
    }
  });

  /*
   * A document id is part of a path. "." and ".." are rejected outright by
   * Firestore, "/" would reach into another collection, and "__" is reserved.
   * None of these can come out of safeRoleId, but an edit and a delete both
   * take the id straight from the client.
   */
  it("refuses an id that would escape or break its own document path", () => {
    for (const id of [
      ".", "..", "a/b", "roles/admin", "__proto__", "__name__",
      "Finance", "finance role", "-finance", "finance-", "fin--ance",
      "финанс", "finance.view",
    ]) {
      assert.match(roleIdBlocker(id) ?? "",
        /lowercase letters, numbers and hyphens/,
        `${id} should be refused as a document id`);
    }
  });

  it("refuses an id longer than the limit", () => {
    assert.match(roleIdBlocker("a".repeat(MAX_ROLE_ID_LENGTH + 1)) ?? "",
      /cannot be longer than/);
    assert.equal(roleIdBlocker("a".repeat(MAX_ROLE_ID_LENGTH)), null);
  });

  /*
   * A built-in role is defined in code, and resolution reads the code rather
   * than the document. A roles/finance document would be listed by the Roles
   * tab and ignored by every permission check, which is the worst kind of
   * disagreement: the screen would say one thing and the server do another.
   */
  it("refuses an id that would shadow a built-in role", () => {
    for (const id of BUILT_IN_ROLE_IDS) {
      assert.match(roleIdBlocker(id) ?? "",
        /is a built-in role and cannot be edited or replaced/,
        `${id} must stay reserved`);
    }
  });
});

describe("validating a custom role", () => {
  const good = {
    name: "Fundraising",
    description: "Donations and the donations report.",
    permissions: ["donations.view", "reports.donations.view"],
  };

  it("accepts a well-formed role and derives its id from the name", () => {
    const result = validateCustomRole(good, MAY_NOT);
    assert.equal(result.ok, true);
    assert.deepEqual(result.role, {
      id: "fundraising",
      name: "Fundraising",
      description: "Donations and the donations report.",
      permissions: ["donations.view", "reports.donations.view"],
    });
  });

  it("keeps the id it was given when editing, so renaming strands nobody", () => {
    const result = validateCustomRole(
      {...good, id: "fundraising", name: "Fundraising lead"}, MAY_NOT);
    assert.equal(result.ok, true);
    assert.equal(result.role.id, "fundraising");
    assert.equal(result.role.name, "Fundraising lead");
  });

  it("returns permissions in catalogue order, not the order they were ticked", () => {
    const result = validateCustomRole({
      ...good,
      permissions: ["reports.donations.view", "donations.view", "donations.view"],
    }, MAY_NOT);
    assert.equal(result.ok, true);
    assert.deepEqual(result.role.permissions,
      ["donations.view", "reports.donations.view"]);
  });

  it("trims the name and description", () => {
    const result = validateCustomRole(
      {...good, name: "  Fundraising  ", description: "  Money.  "}, MAY_NOT);
    assert.equal(result.role.name, "Fundraising");
    assert.equal(result.role.description, "Money.");
  });

  it("accepts a role with no description", () => {
    for (const description of [undefined, null, "", "   ", 7]) {
      const result = validateCustomRole({...good, description}, MAY_NOT);
      assert.equal(result.ok, true);
      assert.equal(result.role.description, "");
    }
  });

  it("refuses a name that is too short or too long", () => {
    for (const name of [undefined, null, "", " ", "a", " a ", 7]) {
      const result = validateCustomRole({...good, name}, MAY_NOT);
      assert.equal(result.ok, false);
      assert.match(result.message, /at least 2 characters/);
    }
    const long = validateCustomRole(
      {...good, name: "a".repeat(MAX_ROLE_NAME_LENGTH + 1)}, MAY_NOT);
    assert.equal(long.ok, false);
    assert.match(long.message, /cannot be longer than/);
  });

  it("refuses a description that is too long", () => {
    const result = validateCustomRole(
      {...good, description: "a".repeat(MAX_ROLE_DESCRIPTION_LENGTH + 1)},
      MAY_NOT);
    assert.equal(result.ok, false);
    assert.match(result.message, /description cannot be longer than/);
  });

  it("refuses a name with no letters or numbers to make an id from", () => {
    const result = validateCustomRole({...good, name: "!!!!"}, MAY_NOT);
    assert.equal(result.ok, false);
    assert.match(result.message, /at least one letter or number/);
  });

  it("refuses a name that would shadow a built-in role", () => {
    for (const name of ["Finance", "finance", "  Viewer  ", "superadmin"]) {
      const result = validateCustomRole({...good, name}, MAY_NOT);
      assert.equal(result.ok, false, `${name} should be refused`);
      assert.match(result.message, /built-in role/);
    }
  });

  it("refuses a permission the catalogue does not define", () => {
    for (const permission of [
      "not.a.permission", "admins.create", "registrations.view ", "", 7, null,
    ]) {
      const result = validateCustomRole(
        {...good, permissions: ["donations.view", permission]}, MAY_NOT);
      assert.equal(result.ok, false, `${String(permission)} should be refused`);
      assert.match(result.message, /is not a permission this system knows/);
    }
  });

  /*
   * A role that grants nothing is not a Firestore error, but a member holding
   * only empty roles resolves to no permissions and is signed straight back
   * out, which reads as a broken dashboard rather than as a role with nothing
   * in it.
   */
  it("refuses a role that grants nothing", () => {
    for (const permissions of [undefined, null, "donations.view", 7]) {
      const result = validateCustomRole({...good, permissions}, MAY_NOT);
      assert.equal(result.ok, false);
      assert.match(result.message, /Choose what this role may do/);
    }
    const empty = validateCustomRole({...good, permissions: []}, MAY_NOT);
    assert.equal(empty.ok, false);
    assert.match(empty.message, /at least one thing this role may do/);
  });

  /*
   * The escalation this closes: someone holding team.manage but not
   * team.manage_superadmins writes a role granting team.manage_superadmins,
   * gives it to themselves, and is now able to make superadmins.
   */
  it("refuses to put team.manage_superadmins in a role unless the author holds it", () => {
    const refused = validateCustomRole(
      {...good, permissions: ["donations.view", "team.manage_superadmins"]},
      MAY_NOT);
    assert.equal(refused.ok, false);
    assert.match(refused.message, /manage superadmins/);

    const allowed = validateCustomRole(
      {...good, permissions: ["donations.view", "team.manage_superadmins"]},
      MAY_MANAGE);
    assert.equal(allowed.ok, true);
    assert.ok(allowed.role.permissions.includes("team.manage_superadmins"));
  });

  /*
   * team.manage is deliberately not restricted the same way: holding it is
   * what gives someone the role editor in the first place, so passing it on
   * grants nothing the author did not already have.
   */
  it("lets anyone who can edit roles pass team.manage on", () => {
    const result = validateCustomRole(
      {...good, permissions: ["team.view", "team.manage"]}, MAY_NOT);
    assert.equal(result.ok, true);
    assert.deepEqual(result.role.permissions, ["team.view", "team.manage"]);
  });

  it("accepts a role holding the whole catalogue", () => {
    const result = validateCustomRole(
      {...good, permissions: [...PERMISSIONS]}, MAY_MANAGE);
    assert.equal(result.ok, true);
    assert.equal(result.role.permissions.length, PERMISSIONS.length);
  });

  it("refuses an id sent by a client that is not a safe document id", () => {
    const result = validateCustomRole({...good, id: "roles/../admins"}, MAY_NOT);
    assert.equal(result.ok, false);
    assert.match(result.message, /lowercase letters, numbers and hyphens/);
  });
});
