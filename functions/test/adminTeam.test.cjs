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

  it("skips records whose role is not an admin role", () => {
    assert.equal(toAdminTeamRow("uid-3", {email: "x@example.test", role: "viewer"}), null);
    assert.equal(toAdminTeamRow("uid-5", undefined), null);
  });

  // An admin record added outside the dashboard, for example by hand in the
  // Firebase console, holds only a role. The account can sign in and use the
  // dashboard, so the team list has to show it.
  it("keeps an admin whose document has no email, using the Firebase Auth email", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-4", {role: "staff"}, {email: "console@example.test", displayName: null}),
      {id: "uid-4", displayName: "console@example.test", email: "console@example.test", role: "staff"},
    );
  });

  it("prefers the saved name and email over the Firebase Auth record", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-6", {role: "staff", email: "saved@example.test", displayName: "Saved Name"}, {email: "auth@example.test", displayName: "Auth Name"}),
      {id: "uid-6", displayName: "Saved Name", email: "saved@example.test", role: "staff"},
    );
  });

  it("takes the name from Firebase Auth when the document has none", () => {
    assert.equal(
      toAdminTeamRow("uid-7", {role: "superadmin", email: "doc@example.test"}, {displayName: "Auth Name"}).displayName,
      "Auth Name",
    );
  });

  it("keeps an admin with no email anywhere rather than hiding the account", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-8", {role: "staff"}),
      {id: "uid-8", displayName: "", email: "", role: "staff"},
    );
    assert.deepEqual(
      toAdminTeamRow("uid-9", {role: "staff", email: "   "}, {email: null, displayName: "  "}),
      {id: "uid-9", displayName: "", email: "", role: "staff"},
    );
  });

  it("sorts rows by display name without regard to case", () => {
    const rows = [
      {id: "b", displayName: "beatrice", email: "b@example.test", role: "staff"},
      {id: "a", displayName: "Alice", email: "a@example.test", role: "superadmin"},
      {id: "c", displayName: "Charles", email: "c@example.test", role: "staff"},
    ];
    assert.deepEqual(sortAdminTeam(rows).map(({id}) => id), ["a", "b", "c"]);
  });

  it("sorts a row with no name or email last instead of dropping it", () => {
    const rows = [
      {id: "blank", displayName: "", email: "", role: "staff"},
      {id: "a", displayName: "Alice", email: "a@example.test", role: "superadmin"},
    ];
    assert.deepEqual(sortAdminTeam(rows).map(({id}) => id), ["a", "blank"]);
  });
});
