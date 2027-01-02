const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {describe, it} = require("node:test");
const {BUILT_IN_ROLES, hasStudentCenterAccess, isPermission, resolvePermissions} =
  require("../lib/permissions.js");

/*
 * What the dashboard puts on screen, by permission.
 *
 * Source-contract checks, like racePaypalAccess.test.cjs: this suite has no
 * browser and no React renderer, so what is pinned is the gate in the source
 * rather than the pixels. That is enough for the thing worth pinning, because
 * every one of these controls is a one-line condition and the failure mode is
 * somebody deleting the condition.
 *
 * Hiding a control is a courtesy almost everywhere - the server refuses the
 * call regardless - with two exceptions, both recorded in
 * docs/rbac-permissions.md: the Excel exports and the money tiles are built in
 * the browser out of rows the list callable already returned, so the gate in
 * this file is the only gate there is. Those two get the strictest assertions.
 */

const dashboard = fs.readFileSync(
  path.join(__dirname, "..", "..", "src", "app",
    "EventRegistrationsDashboard.tsx"),
  "utf8",
);

/** Every permission the dashboard tests with may(...), as it appears. */
const gated = new Set(
  [...dashboard.matchAll(/\bmay\("([a-z._]+)"\)/g)].map((match) => match[1]));

describe("the dashboard's permission gates", () => {
  it("tests only permissions the catalogue defines", () => {
    for (const permission of gated) {
      assert.equal(isPermission(permission), true,
        `the dashboard gates on ${permission}, which is not a permission. A ` +
        "misspelt name is never held by anyone, so the control it guards " +
        "disappears for everybody - including a superadmin.");
    }
  });

  it("gives every rail item a permission that exists", () => {
    const items = [...dashboard.matchAll(
      /\{view: "(\w+)", label: "[^"]+", icon: \w+, permission: "([a-z._]+)"\}/g)];
    assert.equal(items.length, 5, "the rail no longer has five items");
    const byView = new Map(items.map((match) => [match[1], match[2]]));
    assert.deepEqual([...byView.entries()], [
      ["registrations", "registrations.view"],
      ["sponsors", "sponsors.view"],
      ["inquiries", "sponsors.enquiries.view"],
      ["donations", "donations.view"],
      ["reports", "reports.donations.view"],
    ]);
    for (const permission of byView.values()) {
      assert.equal(isPermission(permission), true);
    }
  });

  /*
   * The exports are the gate. Anyone who can see a list can rebuild the
   * spreadsheet from it byte for byte, so the only thing standing between a
   * role and a file of personal data is this button not being drawn.
   */
  it("hides each export behind its own permission", () => {
    const table = dashboard.match(
      /const EXPORT_PERMISSIONS:[^=]+= \{([^}]+)\}/);
    assert.notEqual(table, null, "EXPORT_PERMISSIONS is gone");
    const pairs = [...table[1].matchAll(/(\w+): "([a-z._]+)"/g)]
      .map((match) => [match[1], match[2]]);
    assert.deepEqual(pairs, [
      ["registrations", "registrations.export"],
      ["donations", "donations.export"],
      ["sponsors", "sponsors.export"],
      ["inquiries", "sponsors.enquiries.export"],
    ]);

    // One button, drawn from that table, and no second path to the workbook.
    const buttons = dashboard.match(/>Export Excel</g) ?? [];
    assert.equal(buttons.length, 1,
      "there should be exactly one Export Excel button, inside " +
      "renderExportButton, so no view can offer an ungated export");
    assert.match(dashboard, /const renderExportButton = \(\) => \{[\s\S]{0,400}?if \(!permission \|\| !may\(permission\)\) return null;/);
  });

  it("hides the money tiles behind registrations.totals.view", () => {
    assert.match(dashboard,
      /\{may\("registrations\.totals\.view"\) && <>\s*\n\s*<h3 className="mt-5">Money<\/h3>/,
      "the money tiles are summed in the browser, so this condition is the " +
      "only place registrations.totals.view is enforced at all");
  });

  it("gates every action that changes a record", () => {
    /*
     * One entry per control, naming the permission and a fragment of the
     * handler it guards. The fragment is what ties the two together: a
     * condition can be moved or rewritten, but if the handler loses its gate
     * the pair stops matching.
     */
    const actions = [
      ["registrations.cancel", "void cancelRegistration(item)"],
      ["registrations.groups.edit", "void withdrawMember(item)"],
      ["registrations.groups.cancel", "void cancelGroup(group)"],
      ["payments.confirm", "void verifyFromMenu(item)"],
      ["payments.unconfirm", "void markRegistrationUnpaid(item)"],
      ["payments.rail.switch", "void switchRegistrationToMpesa(item)"],
      ["donations.hide", "void hideDonation(donation)"],
      ["sponsors.edit", "openSponsorEditor()"],
      ["sponsors.enquiries.edit", "openInquiryEditor(inquiry)"],
      ["sponsors.enquiries.delete", "void deleteInquiry(inquiry)"],
    ];
    for (const [permission, handler] of actions) {
      assert.equal(gated.has(permission), true,
        `the dashboard no longer gates on ${permission}`);
      const index = dashboard.indexOf(handler);
      assert.notEqual(index, -1, `${handler} is no longer in the dashboard`);
      // The gate sits ahead of the handler in the same expression. 900
      // characters is generous for these one-line conditions and still far
      // short of the next control.
      const before = dashboard.slice(Math.max(0, index - 900), index);
      assert.ok(before.includes(`may("${permission}")`),
        `${handler} is not guarded by may("${permission}")`);
    }
  });

  it("gates confirming and unconfirming a donation", () => {
    // These two share one handler with different arguments, so they are
    // matched on the argument rather than the function name.
    for (const [permission, callable] of [
      ["donations.confirm", "confirmGeneralDonation"],
      ["donations.unconfirm", "unconfirmGeneralDonation"],
    ]) {
      assert.match(dashboard, new RegExp(
        `may\\("${permission.replace(/\./g, "\\.")}"\\) && <DropdownMenuItem[^\\n]{0,200}?"${callable}"`),
        `changing a donation to ${callable} is not behind ${permission}`);
    }
  });

  it("gates seeing test donations, which is a read of its own", () => {
    assert.match(dashboard,
      /\{may\("donations\.test\.view"\) && <label className="admin-toggle">/);
  });

  it("loads no list the account may not read", () => {
    /*
     * Not only courtesy: a list callable that is going to be refused is a
     * round trip spent to produce a load error on a view the account is about
     * to be moved off.
     */
    for (const [permission, loader] of [
      ["registrations.view", "loadRegistrations()"],
      ["registrations.groups.view", "loadGroups()"],
      ["sponsors.view", "loadSponsors()"],
      ["sponsors.enquiries.view", "loadSponsorInquiries()"],
      ["donations.view", "loadDonations()"],
    ]) {
      assert.match(dashboard, new RegExp(
        `if \\(may\\("${permission.replace(/\./g, "\\.")}"\\)\\) void ${loader.replace(/[()]/g, "\\$&")}`),
        `the first load of ${loader} is not behind ${permission}`);
    }
  });

  /*
   * team.view still gates it, with one condition added: an account whose rail
   * is empty is on /admin/settings only to reach its own name and password,
   * so Team & roles is not drawn there either.
   */
  it("puts the whole Team & roles screen behind team.view", () => {
    assert.match(dashboard,
      /\{may\("team\.view"\) && navItems\.length > 0 && <TeamAndRoles currentUid=\{currentUid\} canManage=\{may\("team\.manage"\)\} canManageSuperadmins=\{may\("team\.manage_superadmins"\)\}/);
  });

  it("keeps the old Add user form and its callables gone", () => {
    /*
     * The three callables it used no longer exist. A dashboard still calling
     * them would fail at runtime rather than at build time, because a callable
     * is named by a string.
     */
    for (const callable of [
      "listAdminUsers", "createAdminUser", "removeAdminUser",
    ]) {
      assert.equal(dashboard.includes(callable), false,
        `the dashboard still calls ${callable}, which has been removed`);
    }
  });
});

describe("what each role sees on the rail", () => {
  /** The rail items a role would be shown. */
  const railFor = (roleId) => {
    const granted = resolvePermissions({roles: [roleId]});
    return [
      ["registrations", "registrations.view"],
      ["sponsors", "sponsors.view"],
      ["inquiries", "sponsors.enquiries.view"],
      ["donations", "donations.view"],
      ["reports", "reports.donations.view"],
    ].filter(([, permission]) => granted.has(permission)).map(([view]) => view);
  };

  it("shows a superadmin and a staff account everything", () => {
    for (const roleId of ["superadmin", "staff-legacy"]) {
      assert.deepEqual(railFor(roleId),
        ["registrations", "sponsors", "inquiries", "donations", "reports"],
        `${roleId} should still see the whole rail`);
    }
  });

  it("shows the race coordinator the register and the sponsors", () => {
    assert.deepEqual(railFor("race-coordinator"),
      ["registrations", "sponsors", "inquiries"]);
  });

  it("shows finance the register, the donations and the report", () => {
    assert.deepEqual(railFor("finance"),
      ["registrations", "donations", "reports"]);
  });

  /*
   * The empty rail the dashboard has a message for. A scholarship officer
   * works entirely in Student Center, so there is nothing here for them but
   * their own account details.
   */
  it("shows the scholarship officer nothing at all", () => {
    assert.deepEqual(railFor("scholarship-officer"), []);
    assert.match(dashboard, /This account has no dashboard views\./);
  });

  it("shows a viewer every list and no action", () => {
    assert.deepEqual(railFor("viewer"),
      ["registrations", "sponsors", "inquiries", "donations", "reports"]);
    const granted = new Set(BUILT_IN_ROLES.viewer.permissions);
    for (const permission of [...gated]) {
      if (permission.endsWith(".view") || permission === "admins.self.view") continue;
      assert.equal(granted.has(permission), false,
        `a viewer holds ${permission}, so the dashboard would offer them a ` +
        "control that changes something");
    }
  });
});

/*
 * Where an account with an empty rail is sent, and who is offered the link.
 *
 * Source-contract checks like the rest of this file: there is no renderer
 * here, so what is pinned is the condition in the source and the role table
 * behind it. The condition is the whole feature — delete it and a scholarship
 * officer is back on an empty dashboard.
 */
describe("Student Center, from the website dashboard", () => {
  /** The same rail the dashboard builds, for a role on its own. */
  const railIsEmpty = (roleId) => {
    const granted = resolvePermissions({roles: [roleId]});
    return ![
      "registrations.view",
      "sponsors.view",
      "sponsors.enquiries.view",
      "donations.view",
      "reports.donations.view",
    ].some((permission) => granted.has(permission));
  };
  const reaches = (roleId) =>
    hasStudentCenterAccess(BUILT_IN_ROLES[roleId].permissions);

  it("asks the shared helper rather than listing permissions again", () => {
    assert.match(
      dashboard,
      /import \{hasStudentCenterAccess\} from "\.\.\/\.\.\/functions\/src\/permissions"/,
      "the dashboard must use the catalogue helper, not its own list",
    );
    assert.equal(
      /applicants\.view|scholars\.view|beneficiaries\.view|resources\.view/
        .test(dashboard),
      false,
      "a Student Center permission is named in the dashboard by hand",
    );
  });

  it("draws the link only for an account that reaches a list", () => {
    assert.match(
      dashboard,
      /\{reachesStudentCenter && <li>[\s\S]{0,200}?\/admin\/scholarships/,
      "the Student Center link is not behind reachesStudentCenter",
    );
  });

  it("redirects an empty rail there, and replaces rather than pushes", () => {
    assert.match(dashboard, /window\.location\.replace\("\/admin\/scholarships"\)/);
    assert.match(dashboard, /if \(!hasStudentCenterAccess\(permissions\)\) return;/);
    assert.match(dashboard, /if \(navItems\.length > 0\) return;/);
  });

  it("never redirects before the server has answered", () => {
    assert.match(
      dashboard,
      /if \(isCheckingUserAccess \|\| permissions === null\) return;/,
      "an unknown permission set must not move anybody",
    );
  });

  // \r?\n because this file is checked out with CRLF on Windows.
  it("leaves Settings alone, so /admin/settings keeps working", () => {
    assert.match(dashboard, /if \(activeView === "settings"\) return;\r?\n\s*if \(navItems\.length > 0\) return;/);
  });

  it("stops the registrations spinner for an account that cannot read them", () => {
    assert.match(
      dashboard,
      /if \(!may\("registrations\.view"\)\) setIsLoadingRegistrations\(false\);/,
    );
  });

  /*
   * The table from the brief. Superadmin and staff keep the link and are
   * never redirected, because their rail is full. Scholarship officer is the
   * one role that is both empty here and at home there.
   */
  const expected = {
    "superadmin": {rail: false, link: true},
    "staff-legacy": {rail: false, link: true},
    "race-coordinator": {rail: false, link: false},
    "finance": {rail: false, link: false},
    "scholarship-officer": {rail: true, link: true},
    "viewer": {rail: false, link: true},
  };

  for (const [roleId, want] of Object.entries(expected)) {
    it(`${roleId}: rail ${want.rail ? "empty" : "has items"}, link ${want.link ? "shown" : "hidden"}`, () => {
      assert.equal(railIsEmpty(roleId), want.rail);
      assert.equal(reaches(roleId), want.link);
    });
  }

  it("redirects exactly the roles that are empty here and welcome there", () => {
    const redirected = Object.keys(expected)
      .filter((roleId) => railIsEmpty(roleId) && reaches(roleId));
    assert.deepEqual(redirected, ["scholarship-officer"]);
  });

  /*
   * The pair that would strand somebody: an empty rail and no Student Center
   * either. Nobody built in is in that position, and if a custom role ever
   * is, the redirect stands aside and the dashboard's own message explains.
   */
  it("strands nobody: an empty rail with no Student Center keeps the message", () => {
    const stranded = Object.keys(expected)
      .filter((roleId) => railIsEmpty(roleId) && !reaches(roleId));
    assert.deepEqual(stranded, []);
    assert.match(dashboard, /This account has no dashboard views\./);
  });
});
