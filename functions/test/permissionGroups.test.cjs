const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  PERMISSION_GROUPS,
  groupForPermission,
  groupGrantedPermissions,
  permissionSummary,
} = require("../lib/permissionGroups.js");
const {
  BUILT_IN_ROLES,
  PERMISSIONS,
  PERMISSION_CATALOGUE,
} = require("../lib/permissions.js");

/*
 * The groups are what the Roles tab renders. A permission that belongs to no
 * group cannot be ticked when building a custom role, and would not appear in
 * a built-in role's list either - an omission nobody would see on screen,
 * because what is missing is exactly what is not drawn. So the covering
 * property is asserted here rather than trusted.
 */

describe("the permission groups", () => {
  it("covers the catalogue exactly once", () => {
    const placed = PERMISSION_GROUPS.flatMap((group) => group.permissions);
    assert.deepEqual([...placed].sort(), [...PERMISSIONS].sort(),
      "every permission must be in exactly one group, and no group may name " +
      "a permission that does not exist");
    assert.equal(placed.length, new Set(placed).size,
      "a permission is in two groups at once");
  });

  it("keeps each group's permissions in catalogue order", () => {
    const order = new Map(PERMISSIONS.map((name, index) => [name, index]));
    for (const group of PERMISSION_GROUPS) {
      const indexes = group.permissions.map((name) => order.get(name));
      assert.deepEqual(indexes, [...indexes].sort((a, b) => a - b),
        `${group.id} lists its permissions out of catalogue order`);
    }
  });

  it("gives every group an id, a label and at least one permission", () => {
    const ids = new Set();
    for (const group of PERMISSION_GROUPS) {
      assert.match(group.id, /^[a-z]+$/);
      assert.equal(ids.has(group.id), false, `${group.id} is listed twice`);
      ids.add(group.id);
      assert.ok(group.label.length > 0);
      assert.ok(group.permissions.length > 0, `${group.id} is empty`);
    }
  });

  it("agrees with the catalogue about which app enforces what", () => {
    const appOf = new Map(
      PERMISSION_CATALOGUE.map((entry) => [entry.name, entry.app]));
    for (const group of PERMISSION_GROUPS) {
      for (const permission of group.permissions) {
        assert.equal(appOf.get(permission), group.app,
          `${permission} sits in a ${group.app} group but the catalogue ` +
          `calls it ${appOf.get(permission)}`);
      }
    }
  });

  it("labels every Student Center group as such", () => {
    /*
     * Someone building a role has to be able to tell at a glance which half of
     * the product a heading belongs to, because the two have permissions with
     * names as similar as settings.view and registrations.view.
     */
    for (const group of PERMISSION_GROUPS) {
      if (group.app !== "student-center") continue;
      assert.match(group.label, /^Student Center · /,
        `${group.id} does not say which app it belongs to`);
    }
  });

  it("finds the group a permission belongs to", () => {
    assert.equal(groupForPermission("payments.confirm").id, "payments");
    assert.equal(groupForPermission("scholars.archive").id, "scholars");
    assert.equal(groupForPermission("team.manage").id, "team");
    assert.equal(groupForPermission("not.a.permission"), undefined);
  });

  it("reads a permission's plain-language summary from the catalogue", () => {
    assert.equal(
      permissionSummary("registrations.export"),
      "Export the race register to Excel");
    assert.equal(permissionSummary("not.a.permission"), "");
    for (const permission of PERMISSIONS) {
      assert.ok(permissionSummary(permission).length > 0,
        `${permission} has no summary to show`);
    }
  });
});

describe("arranging a role's permissions by area", () => {
  it("leaves out the areas a role reaches nothing in", () => {
    const granted = groupGrantedPermissions(
      BUILT_IN_ROLES["scholarship-officer"].permissions);
    const ids = granted.map(({group}) => group.id);
    assert.deepEqual(ids, [
      "account",
      "applicants",
      "scholars",
      "beneficiaries",
      "documents",
      "resources",
      "records",
    ]);
  });

  it("returns the areas in the groups' own order, not the role's", () => {
    const granted = groupGrantedPermissions([
      "team.view", "registrations.view", "scholars.view", "payments.confirm",
    ]);
    assert.deepEqual(granted.map(({group}) => group.id),
      ["registrations", "payments", "scholars", "team"]);
  });

  it("covers every area for a superadmin", () => {
    const granted = groupGrantedPermissions(
      BUILT_IN_ROLES.superadmin.permissions);
    assert.equal(granted.length, PERMISSION_GROUPS.length);
    const total = granted.reduce(
      (sum, {permissions}) => sum + permissions.length, 0);
    assert.equal(total, PERMISSIONS.length);
  });

  it("ignores a name that is not a permission", () => {
    const granted = groupGrantedPermissions(["not.a.permission", "team.view"]);
    assert.deepEqual(granted.map(({group}) => group.id), ["team"]);
    assert.deepEqual(granted[0].permissions, ["team.view"]);
  });

  it("gives nothing for a role that grants nothing", () => {
    assert.deepEqual(groupGrantedPermissions([]), []);
  });
});
