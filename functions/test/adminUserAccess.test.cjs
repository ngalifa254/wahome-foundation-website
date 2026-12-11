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

describe("admin removal rules", () => {
  const {adminRemovalBlocker} = require("../lib/adminUserAccess.js");
  const base = {callerUid: "me", callerRole: "superadmin", callerCanManageUsers: true, targetUid: "them", targetRole: "staff", superadminCount: 2};

  it("allows a manager to remove a staff member", () => {
    assert.equal(adminRemovalBlocker(base), null);
    assert.equal(adminRemovalBlocker({...base, callerRole: "staff"}), null);
  });

  it("blocks callers without user-management access", () => {
    assert.match(adminRemovalBlocker({...base, callerCanManageUsers: false}), /permission/);
  });

  it("blocks removing your own account", () => {
    assert.match(adminRemovalBlocker({...base, targetUid: "me"}), /your own account/);
  });

  it("lets only superadmins remove a superadmin", () => {
    assert.match(adminRemovalBlocker({...base, callerRole: "staff", targetRole: "superadmin"}), /Only a superadmin/);
    assert.equal(adminRemovalBlocker({...base, targetRole: "superadmin"}), null);
  });

  it("never removes the last superadmin", () => {
    assert.match(adminRemovalBlocker({...base, targetRole: "superadmin", superadminCount: 1}), /last superadmin/);
  });
});
