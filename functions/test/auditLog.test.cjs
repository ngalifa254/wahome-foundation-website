const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  buildAuditEntry,
  describeRoles,
  diffPermissions,
  summarizeChange,
} = require("../lib/auditLog.js");

const ROLE_NAMES = new Map([
  ["superadmin", "Superadmin"],
  ["staff-legacy", "Staff (legacy)"],
  ["finance", "Finance"],
  ["race-coordinator", "Race coordinator"],
  ["viewer", "Viewer"],
]);

const WILSON = {uid: "boss", email: "wilson@example.test", name: "Wilson"};

/** A change with sensible defaults, overridden per test. */
const entry = (overrides) => ({
  action: "member.roles_changed",
  actor: WILSON,
  target: {type: "member", id: "member-1", label: "Jane Doe"},
  before: {roles: ["staff-legacy"]},
  after: {roles: ["finance"]},
  ...overrides,
});

describe("naming roles in a sentence", () => {
  it("joins them the way a sentence would", () => {
    assert.equal(describeRoles(["finance"], ROLE_NAMES), "Finance");
    assert.equal(describeRoles(["finance", "viewer"], ROLE_NAMES),
      "Finance and Viewer");
    assert.equal(
      describeRoles(["finance", "viewer", "race-coordinator"], ROLE_NAMES),
      "Finance, Viewer and Race coordinator");
  });

  it("says so when there are none", () => {
    assert.equal(describeRoles([], ROLE_NAMES), "no roles");
  });

  /*
   * A role can be deleted after the change it appears in. The entry still has
   * to name something, so the id stands in for a name nobody can look up any
   * more.
   */
  it("falls back to the id for a role it has no name for", () => {
    assert.equal(describeRoles(["fundraising"], ROLE_NAMES), "fundraising");
    assert.equal(describeRoles(["finance", "gone"], ROLE_NAMES),
      "Finance and gone");
  });
});

describe("what changed between two permission lists", () => {
  it("reports what was added and what was taken away", () => {
    assert.deepEqual(
      diffPermissions(["a", "b", "c"], ["b", "c", "d"]),
      {added: ["d"], removed: ["a"]});
  });

  it("reports nothing when the lists match", () => {
    assert.deepEqual(diffPermissions(["a", "b"], ["a", "b"]),
      {added: [], removed: []});
  });

  it("treats a reordering as no change", () => {
    assert.deepEqual(diffPermissions(["a", "b"], ["b", "a"]),
      {added: [], removed: []});
  });

  it("handles an empty list on either side", () => {
    assert.deepEqual(diffPermissions([], ["a"]), {added: ["a"], removed: []});
    assert.deepEqual(diffPermissions(["a"], []), {added: [], removed: ["a"]});
  });
});

describe("the sentence stored on an entry", () => {
  it("describes a member being added", () => {
    assert.equal(
      summarizeChange(entry({
        action: "member.added",
        before: null,
        after: {roles: ["finance", "viewer"]},
      }), ROLE_NAMES),
      "Wilson added Jane Doe to the team as Finance and Viewer.");
  });

  it("describes a member's roles changing, both sides named", () => {
    assert.equal(
      summarizeChange(entry({}), ROLE_NAMES),
      "Wilson changed Jane Doe's roles from Staff (legacy) to Finance.");
  });

  it("describes a member being removed, and what they were holding", () => {
    assert.equal(
      summarizeChange(entry({
        action: "member.removed",
        before: {roles: ["superadmin"]},
        after: null,
      }), ROLE_NAMES),
      "Wilson removed Jane Doe from the team, giving up Superadmin.");
  });

  it("describes a role being created", () => {
    assert.equal(
      summarizeChange(entry({
        action: "role.created",
        target: {type: "role", id: "fundraising", label: "Fundraising"},
        before: null,
        after: {name: "Fundraising", permissions: ["a", "b", "c"]},
      }), ROLE_NAMES),
      "Wilson created the role Fundraising with 3 permissions.");
  });

  it("counts one permission in the singular", () => {
    assert.match(
      summarizeChange(entry({
        action: "role.created",
        target: {type: "role", id: "r", label: "R"},
        before: null,
        after: {name: "R", permissions: ["a"]},
      }), ROLE_NAMES),
      /with 1 permission\./);
  });

  it("describes exactly what an edit to a role changed", () => {
    assert.equal(
      summarizeChange(entry({
        action: "role.updated",
        target: {type: "role", id: "fundraising", label: "Fundraising lead"},
        before: {
          name: "Fundraising",
          description: "Money.",
          permissions: ["a", "b", "c"],
        },
        after: {
          name: "Fundraising lead",
          description: "Money and reports.",
          permissions: ["b", "c", "d", "e"],
        },
      }), ROLE_NAMES),
      "Wilson edited the role Fundraising lead: renamed it to Fundraising " +
      "lead, changed its description, added 2 permissions and removed 1 " +
      "permission.");
  });

  it("names only the parts of a role that moved", () => {
    assert.equal(
      summarizeChange(entry({
        action: "role.updated",
        target: {type: "role", id: "r", label: "R"},
        before: {name: "R", description: "", permissions: ["a"]},
        after: {name: "R", description: "", permissions: ["a", "b"]},
      }), ROLE_NAMES),
      "Wilson edited the role R: added 1 permission.");
  });

  /*
   * Saving a form without touching it still writes an entry, because the write
   * happened. It should read as what it was rather than inventing a change.
   */
  it("says plainly when a save changed nothing", () => {
    assert.equal(
      summarizeChange(entry({
        action: "role.updated",
        target: {type: "role", id: "r", label: "R"},
        before: {name: "R", description: "x", permissions: ["a"]},
        after: {name: "R", description: "x", permissions: ["a"]},
      }), ROLE_NAMES),
      "Wilson saved the role R without changing it.");
  });

  it("describes a role being deleted", () => {
    assert.equal(
      summarizeChange(entry({
        action: "role.deleted",
        target: {type: "role", id: "fundraising", label: "Fundraising"},
        before: {name: "Fundraising", permissions: ["a", "b"]},
        after: null,
      }), ROLE_NAMES),
      "Wilson deleted the role Fundraising, which granted 2 permissions.");
  });

  it("falls back from the actor's name to their email, then their uid", () => {
    assert.match(
      summarizeChange(entry({actor: {uid: "boss", email: "w@example.test", name: "  "}}), ROLE_NAMES),
      /^w@example\.test changed/);
    assert.match(
      summarizeChange(entry({actor: {uid: "boss", email: "", name: ""}}), ROLE_NAMES),
      /^boss changed/);
  });

  it("falls back from the target's label to its id", () => {
    assert.match(
      summarizeChange(entry({target: {type: "member", id: "member-1", label: ""}}), ROLE_NAMES),
      /changed member-1's roles/);
  });
});

describe("the entry written to Firestore", () => {
  it("flattens the change into the fields the log stores", () => {
    assert.deepEqual(buildAuditEntry(entry({}), ROLE_NAMES), {
      action: "member.roles_changed",
      actorUid: "boss",
      actorEmail: "wilson@example.test",
      actorName: "Wilson",
      targetType: "member",
      targetId: "member-1",
      targetLabel: "Jane Doe",
      before: {roles: ["staff-legacy"]},
      after: {roles: ["finance"]},
      summary: "Wilson changed Jane Doe's roles from Staff (legacy) to Finance.",
    });
  });

  /*
   * Firestore rejects an undefined field, so an absent before or after has to
   * be a real null rather than left off.
   */
  it("stores null rather than nothing for a side that does not exist", () => {
    const built = buildAuditEntry(entry({
      action: "member.added", before: undefined, after: {roles: ["finance"]},
    }), ROLE_NAMES);
    assert.equal(built.before, null);
    assert.equal("before" in built, true);
  });

  it("writes the sentence with the names as they are now, and keeps the ids", () => {
    const built = buildAuditEntry(entry({
      before: {roles: ["finance"]},
      after: {roles: ["race-coordinator"]},
    }), ROLE_NAMES);
    assert.match(built.summary, /from Finance to Race coordinator/);
    // The raw ids are kept beside the sentence, so a reader can see exactly
    // what moved even once the names have changed.
    assert.deepEqual(built.before, {roles: ["finance"]});
    assert.deepEqual(built.after, {roles: ["race-coordinator"]});
  });
});
