const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {canGrantAdminRole, hasAdminUserManagementAccess} = require("../lib/adminUserAccess.js");

describe("admin user management permissions", () => {
  it("allows superadmins to manage users without an extra flag", () => {
    assert.equal(hasAdminUserManagementAccess({role: "superadmin"}), true);
  });

  it("requires the exact true permission value for staff", () => {
    assert.equal(hasAdminUserManagementAccess({role: "staff", canManageUsers: true}), true);
    assert.equal(hasAdminUserManagementAccess({role: "staff", canManageUsers: "true"}), false);
    assert.equal(hasAdminUserManagementAccess({role: "staff", canManageUsers: false}), false);
  });

  it("rejects missing or unsupported admin roles", () => {
    assert.equal(hasAdminUserManagementAccess({canManageUsers: true}), false);
    assert.equal(hasAdminUserManagementAccess({role: "owner", canManageUsers: true}), false);
  });

  it("lets only superadmins grant the superadmin role", () => {
    assert.equal(canGrantAdminRole("superadmin", "superadmin"), true);
    assert.equal(canGrantAdminRole("staff", "superadmin"), false);
    assert.equal(canGrantAdminRole("staff", "staff"), true);
  });
});
