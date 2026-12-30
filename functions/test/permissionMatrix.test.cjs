const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {describe, it} = require("node:test");
const {
  BUILT_IN_ROLES,
  PERMISSIONS,
  resolvePermissions,
} = require("../lib/permissions.js");

/*
 * The compatibility proof for phase 1.
 *
 * Every admin callable used to ask one question - does admins/{uid} exist and
 * is its role "staff" or "superadmin" - and now asks for a named permission.
 * This file pins both halves of the claim that nothing changed:
 *
 *   1. Each guarded callable demands the permission the audit assigned it.
 *      Read out of the source, because loading index.js would initialise
 *      firebase-admin and demand the PayPal secrets.
 *   2. For every one of those permissions, a superadmin and a staff account
 *      resolve to "allowed" and an unknown role resolves to "refused" - which
 *      is exactly who was allowed and refused before.
 *
 * Together: the same accounts reach the same actions, by a different route.
 */

const source = fs.readFileSync(
  path.join(__dirname, "..", "src", "index.ts"),
  "utf8",
);

/**
 * Returns the source of one exported callable, up to the next export.
 * @param {string} name The exported callable name.
 * @return {string} The callable's source text.
 */
function callableSource(name) {
  const start = source.indexOf(`export const ${name} = onCall(`);
  assert.notEqual(start, -1, `${name} is no longer an onCall export`);
  const next = source.indexOf("\nexport ", start + 1);
  return source.slice(start, next === -1 ? source.length : next);
}

/*
 * Every admin callable, and the permission it now demands. The right-hand
 * column is the audit's own mapping: docs/rbac-audit.md section 6.
 */
const CALLABLE_PERMISSIONS = {
  // Registrations and groups
  listEventRegistrations: "registrations.view",
  listRaceGroups: "registrations.groups.view",
  cancelRaceRegistration: "registrations.cancel",
  previewRaceGroupWithdrawal: "registrations.groups.edit",
  withdrawRaceGroupMember: "registrations.groups.edit",
  cancelRaceGroup: "registrations.groups.cancel",
  // Payments
  confirmRaceRegistration: "payments.confirm",
  confirmRaceGroup: "payments.confirm",
  unconfirmRaceRegistration: "payments.unconfirm",
  getRacePaymentStatus: "payments.status.view",
  switchRaceRegistrationToMpesa: "payments.rail.switch",
  reconcileRacePayPalCapture: "payments.paypal.reconcile",
  reconcileDonationPayPalCapture: "payments.paypal.reconcile",
  ensurePayPalWebhook: "payments.paypal.configure",
  // Donations
  listGeneralDonations: "donations.view",
  listDonationAttempts: "donations.attempts.view",
  confirmGeneralDonation: "donations.confirm",
  unconfirmGeneralDonation: "donations.unconfirm",
  hideGeneralDonation: "donations.hide",
  // Sponsors
  listEventSponsors: "sponsors.view",
  saveEventSponsor: "sponsors.edit",
  deleteEventSponsor: "sponsors.delete",
  listSponsorInquiries: "sponsors.enquiries.view",
  updateSponsorInquiry: "sponsors.enquiries.edit",
  deleteSponsorInquiry: "sponsors.enquiries.delete",
  // Reports
  getAdminReport: "reports.donations.view",
  // Administrator accounts
  getAdminUserManagementAccess: "admins.self.view",
  getAdminUserManagementAccessV2: "admins.self.view",
  listAdminUsers: "admins.self.view",
  createAdminUser: "admins.self.view",
  removeAdminUser: "admins.self.view",
};

/*
 * The checks that run inside a callable, after the outer guard.
 *
 * Five callables ask twice. The admin-account ones are guarded by
 * admins.self.view - "are you an administrator at all" - and then make the
 * real decision against a second permission, which is how they kept their
 * own refusal wording. saveEventSponsor and listGeneralDonations each have a
 * narrower permission for one part of what they do.
 *
 * So holding the outer permission is not the same as being able to use the
 * callable, and the matrix below checks both halves.
 */
const SECOND_STAGE_PERMISSIONS = {
  listAdminUsers: "admins.view",
  createAdminUser: "admins.create",
  removeAdminUser: "admins.remove",
  saveEventSponsor: "sponsors.confirm",
  listGeneralDonations: "donations.test.view",
};

/** The callables the public checkout needs, which must stay unguarded. */
const PUBLIC_CALLABLES = [
  "registerEvent",
  "registerEventGroup",
  "recordMpesaDonation",
  "startDonationPayPalOrder",
  "captureDonationPayPalOrder",
  "startRacePayPalOrder",
  "captureRacePayPalOrder",
  "submitSponsorInquiry",
];

/** An account as admins/{uid} holds it, and whether it should be allowed. */
const SUPERADMIN_LEGACY = {role: "superadmin"};
const SUPERADMIN_MIGRATED = {role: "superadmin", roles: ["superadmin"]};
const STAFF_LEGACY = {role: "staff"};
const STAFF_MIGRATED = {role: "staff", roles: ["staff-legacy"]};

/** Accounts that must resolve to nothing at all. */
const NOBODY = {
  "an unknown role": {role: "viewer"},
  "an empty document": {},
  "no role field": {email: "someone@example.test"},
  "a role of the wrong type": {role: 7},
  "a role with stray whitespace": {role: "staff "},
  "a capitalized role": {role: "Staff"},
  "an unknown role id": {roles: ["not-a-role"]},
  "an empty roles array": {roles: []},
  "a roles array of rubbish": {roles: [7, null, "", "   "]},
};

describe("every admin callable demands its audited permission", () => {
  for (const [callable, permission] of Object.entries(CALLABLE_PERMISSIONS)) {
    it(`${callable} demands ${permission}`, () => {
      const body = callableSource(callable);
      const quoted = permission.replace(/\./g, "\\.");
      assert.match(
        body,
        new RegExp(`require(?:Permission|Access)\\(request\\.auth\\?\\.uid, "${quoted}"`),
        `${callable} must go through requirePermission or requireAccess with ` +
        `"${permission}". Every admin action is a public endpoint; the guard ` +
        "is the only thing between it and the internet.",
      );
    });
  }

  it("leaves the public checkout callables unguarded", () => {
    for (const callable of PUBLIC_CALLABLES) {
      const body = callableSource(callable);
      assert.equal(
        /require(?:Permission|Access)\(/.test(body),
        false,
        `${callable} must stay reachable without a signed-in caller. A ` +
        "participant paying their own entry fee is never signed in.",
      );
    }
  });

  for (const [callable, permission] of Object.entries(SECOND_STAGE_PERMISSIONS)) {
    it(`${callable} also checks ${permission} inside`, () => {
      const body = callableSource(callable);
      const quoted = permission.replace(/\./g, "\\.");
      assert.match(
        body,
        new RegExp(`permissions\\.has\\("${quoted}"\\)`),
        `${callable} must still make its narrower decision against ` +
        `"${permission}".`,
      );
    });
  }

  it("checks every guarded callable this suite knows about", () => {
    /*
     * A new admin callable added without a line in CALLABLE_PERMISSIONS would
     * otherwise be silently unchecked here. Count the guards in the source
     * instead, so the matrix cannot fall behind index.ts.
     */
    const guards = source.match(/require(?:Permission|Access)\(request\.auth\?\.uid,/g) ?? [];
    assert.equal(
      guards.length,
      Object.keys(CALLABLE_PERMISSIONS).length,
      "index.ts holds a different number of permission guards than this " +
      "matrix lists. Add the new callable to CALLABLE_PERMISSIONS.",
    );
  });
});

describe("the permission matrix", () => {
  const everyPermission = [...new Set(Object.values(CALLABLE_PERMISSIONS))];

  it("gives a superadmin every permission, migrated or not", () => {
    for (const record of [SUPERADMIN_LEGACY, SUPERADMIN_MIGRATED]) {
      const granted = resolvePermissions(record);
      assert.equal(granted.size, PERMISSIONS.length);
      for (const permission of everyPermission) {
        assert.equal(granted.has(permission), true,
          `a superadmin must keep ${permission}`);
      }
    }
  });

  it("gives staff every guarded permission it held before, migrated or not", () => {
    /*
     * This is the heart of it. Before phase 1 a staff account passed every one
     * of these guards, because every guard was the same role test. It must
     * still pass all of them.
     */
    for (const record of [STAFF_LEGACY, STAFF_MIGRATED]) {
      const granted = resolvePermissions(record);
      for (const permission of everyPermission) {
        assert.equal(granted.has(permission), true,
          `a staff account must keep ${permission}`);
      }
    }
  });

  it("still withholds the two superadmin-only admin powers from staff", () => {
    for (const record of [STAFF_LEGACY, STAFF_MIGRATED]) {
      const granted = resolvePermissions(record);
      assert.equal(granted.has("admins.create.superadmin"), false);
      assert.equal(granted.has("admins.remove.superadmin"), false);
    }
  });

  it("resolves staff and superadmin the same before and after migration", () => {
    assert.deepEqual(
      [...resolvePermissions(STAFF_LEGACY)].sort(),
      [...resolvePermissions(STAFF_MIGRATED)].sort(),
    );
    assert.deepEqual(
      [...resolvePermissions(SUPERADMIN_LEGACY)].sort(),
      [...resolvePermissions(SUPERADMIN_MIGRATED)].sort(),
    );
  });

  it("gives an unknown or missing role nothing at all", () => {
    for (const [description, record] of Object.entries(NOBODY)) {
      const granted = resolvePermissions(record);
      assert.equal(granted.size, 0,
        `${description} must resolve to no permissions, got ${granted.size}`);
      for (const permission of everyPermission) {
        assert.equal(granted.has(permission), false,
          `${description} must not hold ${permission}`);
      }
    }
  });

  it("ignores a custom role that is not in Firestore", () => {
    const granted = resolvePermissions({roles: ["finance-contractor"]});
    assert.equal(granted.size, 0);
  });

  it("reads a custom role from Firestore and keeps it to real permissions", () => {
    const custom = new Map([
      ["donations-only", ["donations.view", "not.a.permission"]],
    ]);
    const granted = resolvePermissions({roles: ["donations-only"]}, custom);
    assert.deepEqual([...granted], ["donations.view"]);
  });

  it("unions several roles", () => {
    const granted = resolvePermissions({roles: ["finance", "race-coordinator"]});
    assert.equal(granted.has("donations.view"), true);
    assert.equal(granted.has("registrations.groups.cancel"), true);
    // Neither role reconciles and coordinates at once, but the union does.
    assert.equal(granted.has("payments.paypal.reconcile"), true);
    // And still nothing either of them withholds.
    assert.equal(granted.has("admins.create.superadmin"), false);
    assert.equal(granted.has("applicants.view"), false);
  });

  it("lets a legacy superadmin field win over a narrower roles array", () => {
    /*
     * role is kept for compatibility, so it is checked first. A superadmin
     * whose roles array says otherwise keeps every permission, because that is
     * what the account could do before this change and phase 1 takes nothing
     * away. Demoting a superadmin means clearing the role field too, which is
     * phase 2's job.
     */
    const granted = resolvePermissions({role: "superadmin", roles: ["viewer"]});
    assert.equal(granted.size, PERMISSIONS.length);
  });

  it("lets a roles array override a legacy staff field", () => {
    const granted = resolvePermissions({role: "staff", roles: ["viewer"]});
    assert.deepEqual(
      [...granted].sort(),
      [...BUILT_IN_ROLES.viewer.permissions].sort(),
    );
    assert.equal(granted.has("payments.confirm"), false);
  });
});

describe("what each new role can actually reach", () => {
  /** Which callables a role may call, by the matrix above. */
  const reachable = (roleId) => {
    const granted = resolvePermissions({roles: [roleId]});
    return Object.entries(CALLABLE_PERMISSIONS)
      .filter(([, permission]) => granted.has(permission))
      .map(([callable]) => callable)
      .sort();
  };

  it("lets the race coordinator run the register and the sponsors, and nothing else", () => {
    assert.deepEqual(reachable("race-coordinator"), [
      "cancelRaceGroup",
      "cancelRaceRegistration",
      "confirmRaceGroup",
      "confirmRaceRegistration",
      "createAdminUser",
      "deleteEventSponsor",
      "deleteSponsorInquiry",
      "getAdminUserManagementAccess",
      "getAdminUserManagementAccessV2",
      "getRacePaymentStatus",
      "listAdminUsers",
      "listEventRegistrations",
      "listEventSponsors",
      "listRaceGroups",
      "listSponsorInquiries",
      "previewRaceGroupWithdrawal",
      "removeAdminUser",
      "saveEventSponsor",
      "switchRaceRegistrationToMpesa",
      "unconfirmRaceRegistration",
      "updateSponsorInquiry",
      "withdrawRaceGroupMember",
    ]);
  });

  it("lets finance reach the donations, the reconciliation and the report", () => {
    const reach = reachable("finance");
    for (const callable of [
      "listGeneralDonations", "listDonationAttempts",
      "confirmGeneralDonation", "unconfirmGeneralDonation",
      "hideGeneralDonation", "reconcileDonationPayPalCapture",
      "reconcileRacePayPalCapture", "getAdminReport",
      "confirmRaceRegistration", "listEventRegistrations",
    ]) {
      assert.ok(reach.includes(callable), `finance should reach ${callable}`);
    }
    for (const callable of [
      "cancelRaceRegistration", "cancelRaceGroup", "withdrawRaceGroupMember",
      "saveEventSponsor", "deleteEventSponsor", "ensurePayPalWebhook",
      "switchRaceRegistrationToMpesa",
    ]) {
      assert.equal(reach.includes(callable), false,
        `finance should not reach ${callable}`);
    }
  });

  it("gives the scholarship officer nothing on this app but its own access", () => {
    assert.deepEqual(reachable("scholarship-officer"), [
      "createAdminUser",
      "getAdminUserManagementAccess",
      "getAdminUserManagementAccessV2",
      "listAdminUsers",
      "removeAdminUser",
    ]);
  });

  it("stops the new roles at the admin-account callables second check", () => {
    /*
     * race-coordinator and the rest reach these callables - every role holds
     * admins.self.view - but the second check inside is what decides, and none
     * of them holds it. Reaching a callable is not using it.
     */
    for (const roleId of ["race-coordinator", "finance", "scholarship-officer", "viewer"]) {
      const granted = resolvePermissions({roles: [roleId]});
      for (const permission of ["admins.view", "admins.create", "admins.remove"]) {
        assert.equal(granted.has(permission), false,
          `${roleId} must not hold ${permission}`);
      }
    }
    // Both of today's roles do hold them, which is what kept them working.
    for (const record of [SUPERADMIN_LEGACY, STAFF_LEGACY, STAFF_MIGRATED]) {
      const granted = resolvePermissions(record);
      for (const permission of ["admins.view", "admins.create", "admins.remove"]) {
        assert.equal(granted.has(permission), true,
          `${JSON.stringify(record)} must keep ${permission}`);
      }
    }
  });

  it("lets a viewer read and change nothing", () => {
    const reach = reachable("viewer");
    for (const callable of [
      "listEventRegistrations", "listRaceGroups", "listGeneralDonations",
      "listEventSponsors", "listSponsorInquiries", "getAdminReport",
      "getRacePaymentStatus",
    ]) {
      assert.ok(reach.includes(callable), `a viewer should reach ${callable}`);
    }
    for (const callable of [
      "confirmRaceRegistration", "confirmRaceGroup", "cancelRaceRegistration",
      "cancelRaceGroup", "withdrawRaceGroupMember", "unconfirmRaceRegistration",
      "confirmGeneralDonation", "unconfirmGeneralDonation", "hideGeneralDonation",
      "saveEventSponsor", "deleteEventSponsor", "updateSponsorInquiry",
      "deleteSponsorInquiry", "reconcileRacePayPalCapture",
      "reconcileDonationPayPalCapture", "ensurePayPalWebhook",
      "switchRaceRegistrationToMpesa",
    ]) {
      assert.equal(reach.includes(callable), false,
        `a viewer must not reach ${callable}`);
    }
  });
});
