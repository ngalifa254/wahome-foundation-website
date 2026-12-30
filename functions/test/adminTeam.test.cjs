const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  sortAdminTeam,
  toAdminTeamRow,
  toIsoSignInTime,
} = require("../lib/adminTeam.js");

describe("admin team rows", () => {
  it("maps a valid admin record to the team fields only", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-1", {email: " Jane@Example.test ", displayName: " Jane Doe ", role: "superadmin", roles: ["superadmin"], canManageUsers: true, createdAt: {}}),
      {id: "uid-1", displayName: "Jane Doe", email: "Jane@Example.test", role: "superadmin", roles: ["superadmin"], lastSignInAt: ""},
    );
  });

  it("falls back to the email when no display name was saved", () => {
    assert.equal(toAdminTeamRow("uid-2", {email: "staff@example.test", role: "staff"}).displayName, "staff@example.test");
  });

  it("skips records that are neither a known role nor hold any role id", () => {
    assert.equal(toAdminTeamRow("uid-3", {email: "x@example.test", role: "viewer"}), null);
    assert.equal(toAdminTeamRow("uid-5", undefined), null);
  });

  /*
   * A record carrying only a roles array is a team member. The migration
   * writes both fields and so does every callable, but an account edited by
   * hand in the Firebase console may hold just the array, and hiding it would
   * hide somebody who can sign in.
   */
  it("keeps a record that holds roles but no legacy role field", () => {
    const row = toAdminTeamRow("uid-roles", {email: "f@example.test", roles: ["finance"]});
    assert.equal(row.role, "staff");
    assert.deepEqual(row.roles, ["finance"]);
  });

  it("reads the superadmin role from either field", () => {
    assert.equal(toAdminTeamRow("a", {role: "staff", roles: ["superadmin"]}).role, "superadmin");
    assert.equal(toAdminTeamRow("b", {role: "superadmin", roles: ["finance"]}).role, "superadmin");
    assert.equal(toAdminTeamRow("c", {role: "staff", roles: ["finance"]}).role, "staff");
  });

  it("drops a role id that is not usable text", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-odd", {role: "staff", roles: ["finance", "", "  ", 7, null, "finance"]}).roles,
      ["finance"],
    );
  });

  // An admin record added outside the dashboard, for example by hand in the
  // Firebase console, holds only a role. The account can sign in and use the
  // dashboard, so the team list has to show it.
  it("keeps an admin whose document has no email, using the Firebase Auth email", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-4", {role: "staff"}, {email: "console@example.test", displayName: null}),
      {id: "uid-4", displayName: "console@example.test", email: "console@example.test", role: "staff", roles: [], lastSignInAt: ""},
    );
  });

  it("prefers the saved name and email over the Firebase Auth record", () => {
    assert.deepEqual(
      toAdminTeamRow("uid-6", {role: "staff", email: "saved@example.test", displayName: "Saved Name"}, {email: "auth@example.test", displayName: "Auth Name"}),
      {id: "uid-6", displayName: "Saved Name", email: "saved@example.test", role: "staff", roles: [], lastSignInAt: ""},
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
      {id: "uid-8", displayName: "", email: "", role: "staff", roles: [], lastSignInAt: ""},
    );
    assert.deepEqual(
      toAdminTeamRow("uid-9", {role: "staff", email: "   "}, {email: null, displayName: "  "}),
      {id: "uid-9", displayName: "", email: "", role: "staff", roles: [], lastSignInAt: ""},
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

describe("the last sign-in time", () => {
  /*
   * Firebase Auth answers in RFC 1123, which sorts as text in the wrong order
   * and renders differently in every browser. The row carries ISO 8601 so the
   * dashboard can both sort and format it.
   */
  it("normalizes the RFC 1123 string Firebase Auth returns", () => {
    assert.equal(
      toIsoSignInTime("Mon, 29 Dec 2025 06:11:04 GMT"),
      "2025-12-29T06:11:04.000Z",
    );
  });

  it("passes an ISO 8601 value through unchanged", () => {
    assert.equal(
      toIsoSignInTime("2025-12-29T06:11:04.000Z"),
      "2025-12-29T06:11:04.000Z",
    );
  });

  /*
   * An account that has been invited but has never signed in has no
   * lastSignInTime at all. The Team tab shows "Never", and it must not be told
   * "Invalid Date" instead.
   */
  it("gives an empty string for a missing or unreadable value", () => {
    for (const value of [undefined, null, "", "   ", "not a date", 7, {}]) {
      assert.equal(toIsoSignInTime(value), "", `${String(value)} should give ""`);
    }
  });

  it("reads the time onto the row when Firebase Auth has one", () => {
    const row = toAdminTeamRow("uid-10", {role: "staff", email: "a@example.test"},
      {lastSignInTime: "Mon, 29 Dec 2025 06:11:04 GMT"});
    assert.equal(row.lastSignInAt, "2025-12-29T06:11:04.000Z");
  });
});
