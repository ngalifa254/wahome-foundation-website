const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  MAX_ROLES_PER_MEMBER,
  holdsSuperadmin,
  legacyRoleFor,
  removalBlocker,
  roleAssignmentBlocker,
  roleChangeBlocker,
} = require("../lib/teamChanges.js");
const {resolvePermissions} = require("../lib/permissions.js");

const KNOWN = [
  "superadmin", "staff-legacy", "race-coordinator", "finance",
  "scholarship-officer", "viewer", "fundraising",
];

/** A role change with sensible defaults, overridden per test. */
const change = (overrides) => ({
  actorUid: "boss",
  actorMayManageSuperadmins: true,
  targetUid: "member",
  targetIsSuperadmin: false,
  superadminUids: ["boss", "member"],
  roles: ["finance"],
  knownRoleIds: KNOWN,
  ...overrides,
});

/** A removal with sensible defaults, overridden per test. */
const removal = (overrides) => ({
  actorUid: "boss",
  actorMayManageSuperadmins: true,
  targetUid: "member",
  targetIsSuperadmin: false,
  superadminUids: ["boss", "member"],
  ...overrides,
});

describe("who counts as a superadmin", () => {
  /*
   * The same order resolvePermissions uses, and for the same reason: an
   * account whose legacy role field says "superadmin" holds every permission
   * no matter what its roles array says. Reading the array alone would let a
   * screen demote someone who, to the server, is still a superadmin.
   */
  it("reads either field, with the legacy one winning", () => {
    assert.equal(holdsSuperadmin({role: "superadmin"}), true);
    assert.equal(holdsSuperadmin({roles: ["superadmin"]}), true);
    assert.equal(holdsSuperadmin({role: "superadmin", roles: ["viewer"]}), true);
    assert.equal(holdsSuperadmin({role: "staff", roles: ["superadmin"]}), true);
    assert.equal(holdsSuperadmin({role: "staff", roles: ["finance"]}), false);
    assert.equal(holdsSuperadmin({}), false);
    assert.equal(holdsSuperadmin({role: "Superadmin"}), false);
  });

  it("agrees with resolvePermissions on every one of those records", () => {
    const records = [
      {role: "superadmin"},
      {roles: ["superadmin"]},
      {role: "superadmin", roles: ["viewer"]},
      {role: "staff", roles: ["superadmin"]},
      {role: "staff", roles: ["finance"]},
      {},
    ];
    for (const record of records) {
      const resolved = resolvePermissions(record);
      assert.equal(
        holdsSuperadmin(record),
        resolved.has("team.manage_superadmins"),
        `${JSON.stringify(record)}: the two disagree about superadmin`);
    }
  });
});

describe("the legacy role field written beside the roles array", () => {
  it("is superadmin only when the roles say so", () => {
    assert.equal(legacyRoleFor(["superadmin"]), "superadmin");
    assert.equal(legacyRoleFor(["finance", "superadmin"]), "superadmin");
    assert.equal(legacyRoleFor(["finance"]), "staff");
    assert.equal(legacyRoleFor([]), "staff");
  });

  /*
   * This is what makes a demotion real. Before phase 2, clearing the array but
   * leaving role: "superadmin" left the account resolving to everything.
   */
  it("makes a demotion take effect", () => {
    const roles = ["finance"];
    const demoted = {role: legacyRoleFor(roles), roles};
    assert.equal(holdsSuperadmin(demoted), false);
    assert.equal(resolvePermissions(demoted).has("team.manage"), false);
  });
});

describe("assigning roles", () => {
  it("allows a known role", () => {
    assert.equal(roleAssignmentBlocker({
      roles: ["finance"], knownRoleIds: KNOWN,
      actorMayManageSuperadmins: false,
    }), null);
  });

  it("refuses an empty set of roles", () => {
    assert.match(roleAssignmentBlocker({
      roles: [], knownRoleIds: KNOWN, actorMayManageSuperadmins: true,
    }) ?? "", /at least one role/);
  });

  /*
   * Refused rather than quietly dropped. A role id nobody recognizes grants
   * nothing, so accepting one would produce a member who signs in and is
   * turned straight back out with no explanation.
   */
  it("refuses a role that does not exist", () => {
    const blocker = roleAssignmentBlocker({
      roles: ["finance", "fundraisers"], knownRoleIds: KNOWN,
      actorMayManageSuperadmins: true,
    });
    assert.equal(blocker, '"fundraisers" is not a role that exists.');
  });

  it("refuses more roles than anyone needs", () => {
    const roles = Array.from(
      {length: MAX_ROLES_PER_MEMBER + 1}, (_, i) => `role-${i}`);
    assert.match(roleAssignmentBlocker({
      roles, knownRoleIds: roles, actorMayManageSuperadmins: true,
    }) ?? "", /more than 10 roles/);
  });

  it("refuses granting superadmin without team.manage_superadmins", () => {
    assert.match(roleAssignmentBlocker({
      roles: ["superadmin"], knownRoleIds: KNOWN,
      actorMayManageSuperadmins: false,
    }) ?? "", /manage superadmins/);
    assert.equal(roleAssignmentBlocker({
      roles: ["superadmin"], knownRoleIds: KNOWN,
      actorMayManageSuperadmins: true,
    }), null);
  });
});

describe("changing a member's roles", () => {
  it("allows an ordinary change", () => {
    assert.equal(roleChangeBlocker(change({})), null);
  });

  it("applies every rule about assigning roles", () => {
    assert.match(roleChangeBlocker(change({roles: []})) ?? "",
      /at least one role/);
    assert.match(roleChangeBlocker(change({roles: ["nope"]})) ?? "",
      /is not a role that exists/);
  });

  it("refuses to take superadmin away without the permission to do it", () => {
    assert.match(roleChangeBlocker(change({
      targetIsSuperadmin: true,
      roles: ["finance"],
      actorMayManageSuperadmins: false,
    })) ?? "", /take that role away/);
  });

  it("allows demoting a superadmin while another one remains", () => {
    assert.equal(roleChangeBlocker(change({
      targetIsSuperadmin: true,
      roles: ["finance"],
      superadminUids: ["boss", "member"],
    })), null);
  });

  /*
   * The protection that matters most. Every path to team.manage runs through a
   * role only a superadmin can assign, so an organisation with no superadmin
   * has no way back into the Team & roles screen at all.
   */
  it("refuses to demote the last superadmin", () => {
    assert.equal(roleChangeBlocker(change({
      targetIsSuperadmin: true,
      roles: ["finance"],
      superadminUids: ["member"],
    })), "This is the last superadmin. Give someone else the role first.");
  });

  it("refuses to let the last superadmin demote themselves, and says so", () => {
    const blocker = roleChangeBlocker(change({
      actorUid: "member",
      targetUid: "member",
      targetIsSuperadmin: true,
      roles: ["finance"],
      superadminUids: ["member"],
    }));
    assert.match(blocker ?? "", /^You are the last superadmin\./);
    assert.match(blocker ?? "", /Give someone else the role before/);
  });

  it("lets a superadmin step down while another one remains", () => {
    assert.equal(roleChangeBlocker(change({
      actorUid: "member",
      targetUid: "member",
      targetIsSuperadmin: true,
      roles: ["finance"],
      superadminUids: ["boss", "member"],
    })), null);
  });

  it("lets the last superadmin keep the role while changing the others", () => {
    assert.equal(roleChangeBlocker(change({
      actorUid: "member",
      targetUid: "member",
      targetIsSuperadmin: true,
      roles: ["superadmin", "finance"],
      superadminUids: ["member"],
    })), null);
  });

  /*
   * Deliberately strict: someone holding team.manage but not
   * team.manage_superadmins cannot save a superadmin's roles at all, not even
   * to add an unrelated one alongside the role they are leaving in place.
   *
   * The looser reading - allow it, since nothing is being granted that the
   * member does not already hold - was rejected because it turns on the
   * difference between a grant and a re-save, which is not a difference anyone
   * reading the screen would see. Refusing every edit to a superadmin's roles
   * is one sentence to explain. Adding the unrelated role is still possible:
   * it takes somebody who can manage superadmins.
   */
  it("refuses to save a superadmin's roles at all without that permission", () => {
    assert.equal(roleChangeBlocker(change({
      targetIsSuperadmin: true,
      roles: ["superadmin", "finance"],
      actorMayManageSuperadmins: false,
      superadminUids: ["boss", "member"],
    })), "Only someone who can manage superadmins may grant that role.");

    // And the same person may edit anybody else's roles freely.
    assert.equal(roleChangeBlocker(change({
      targetIsSuperadmin: false,
      roles: ["finance", "race-coordinator"],
      actorMayManageSuperadmins: false,
    })), null);
  });
});

describe("removing a member", () => {
  it("allows an ordinary removal", () => {
    assert.equal(removalBlocker(removal({})), null);
  });

  /*
   * The dashboard's oldest rule here. Removing a member deletes their sign-in
   * account too, so removing your own would end the session that was doing it.
   */
  it("refuses to let anyone remove their own account", () => {
    assert.equal(
      removalBlocker(removal({actorUid: "self", targetUid: "self"})),
      "You cannot remove your own account.");
  });

  it("checks the self rule before anything else", () => {
    // A superadmin removing themselves is refused for being themselves, not
    // for being the last superadmin, whichever is also true.
    assert.equal(
      removalBlocker(removal({
        actorUid: "self",
        targetUid: "self",
        targetIsSuperadmin: true,
        superadminUids: ["self"],
      })),
      "You cannot remove your own account.");
  });

  it("refuses to remove a superadmin without the permission to do it", () => {
    assert.equal(
      removalBlocker(removal({
        targetIsSuperadmin: true,
        actorMayManageSuperadmins: false,
      })),
      "Only someone who can manage superadmins may remove a superadmin.");
  });

  it("refuses to remove the last superadmin", () => {
    assert.equal(
      removalBlocker(removal({
        targetIsSuperadmin: true,
        superadminUids: ["member"],
      })),
      "The last superadmin cannot be removed.");
  });

  it("allows removing a superadmin while another one remains", () => {
    assert.equal(removalBlocker(removal({
      targetIsSuperadmin: true,
      superadminUids: ["boss", "member"],
    })), null);
  });

  it("does not count the target twice when the list repeats", () => {
    assert.equal(removalBlocker(removal({
      targetIsSuperadmin: true,
      superadminUids: ["member", "member"],
    })), "The last superadmin cannot be removed.");
  });
});
