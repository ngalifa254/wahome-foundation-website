const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {sortAdminTeam, toAdminTeamRow} = require("../lib/adminTeam.js");

describe("admin team rows", () => {
  it("maps a valid admin record to the team fields only", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-1", {email: " Jane@Example.test ", displayName: " Jane Doe ", role: "superadmin", canManageUsers: true, createdAt: {}}),
      {id: "uid-1", displayName: "Jane Doe", email: "Jane@Example.test", role: "superadmin"},
    );
  });

  it("falls back to the email when no display name was saved", () => {
    assert.equal(toAdminTeamRow("uid-2", {email: "staff@example.test", role: "staff"}).displayName, "staff@example.test");
  });

  it("skips records with an unknown role or without an email", () => {
    assert.equal(toAdminTeamRow("uid-3", {email: "x@example.test", role: "viewer"}), null);
    assert.equal(toAdminTeamRow("uid-4", {displayName: "No Email", role: "staff"}), null);
    assert.equal(toAdminTeamRow("uid-5", undefined), null);
  });

  it("sorts rows by display name without regard to case", () => {
    const rows = [
      {id: "b", displayName: "beatrice", email: "b@example.test", role: "staff"},
      {id: "a", displayName: "Alice", email: "a@example.test", role: "superadmin"},
      {id: "c", displayName: "Charles", email: "c@example.test", role: "staff"},
    ];
    assert.deepEqual(sortAdminTeam(rows).map(({id}) => id), ["a", "b", "c"]);
  });
});
