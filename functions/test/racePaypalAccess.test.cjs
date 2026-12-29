const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {describe, it} = require("node:test");

/*
 * Who may call the race PayPal callables.
 *
 * These are source-contract checks, not runtime ones. The rest of this suite
 * tests pure modules from ../lib; none of it loads index.js, which would
 * initialise firebase-admin and demand the PayPal secrets. Invoking a callable
 * for real needs the emulator, so what is pinned here is the guard in the
 * source: that the one staff-only callable keeps its check, and that the two
 * the public checkout depends on keep working without a signed-in caller.
 *
 * The decision being guarded, in short: a participant paying their own entry
 * fee is not signed in and never will be, so startRacePayPalOrder and
 * captureRacePayPalOrder have to be reachable by anyone. Their safety comes
 * from the server setting the amount from the stored tier and from the checks
 * in isMatchingRaceCapture, not from knowing who is calling.
 *
 * The guard these two staff-only callables use is now a named permission
 * rather than requirePaymentAdmin. What is pinned is unchanged: that each one
 * still refuses a caller who does not hold it.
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

const STAFF_ONLY = ["getRacePaymentStatus", "switchRaceRegistrationToMpesa"];

const AUTH_GUARDS = [
  "requirePermission",
  "requireAccess",
  "requirePaymentAdmin",
  "requireRegistrationStaff",
  "unauthenticated",
  "admins/",
];

/** The permission each staff-only callable must still demand. */
const STAFF_ONLY_PERMISSIONS = {
  getRacePaymentStatus: "payments.status.view",
  switchRaceRegistrationToMpesa: "payments.rail.switch",
};

describe("race PayPal callable access", () => {
  it("lets only payment admins read a status or release an order", () => {
    for (const name of STAFF_ONLY) {
      const permission = STAFF_ONLY_PERMISSIONS[name];
      assert.match(
        callableSource(name),
        new RegExp(
          "requirePermission\\(request\\.auth\\?\\.uid, " +
          `"${permission.replace(/\./g, "\\.")}"`,
        ),
        `${name} must stay staff-only, behind ${permission}. A registration ` +
        "id alone should not reveal whether that registration was paid, nor " +
        "release its order.",
      );
    }
  });

  it("refuses to release a PayPal order that has taken a payment", () => {
    const body = callableSource("switchRaceRegistrationToMpesa");
    assert.match(
      body,
      /if \(paypalOrderHasPayment\(order\)\) \{\s*\n\s*throw new HttpsError/,
      "A paid order must be refused outright, not merely reported.",
    );
    assert.match(
      body,
      /reconciliation tools/,
      "The refusal must point the admin at reconciliation.",
    );
    // The check has to come before anything is written, or a paid order
    // could be released and the payment orphaned.
    assert.ok(
      body.indexOf("paypalOrderHasPayment(order)") < body.indexOf("registrationRef.update("),
      "The paid-order check must run before the record is changed.",
    );
  });

  it("changes nothing when PayPal cannot be reached", () => {
    const body = callableSource("switchRaceRegistrationToMpesa");
    const caught = body.indexOf("} catch (error) {");
    const aborted = body.indexOf('throw new HttpsError("unavailable"');
    const written = body.indexOf("registrationRef.update(");
    assert.notEqual(caught, -1, "The PayPal lookup must be wrapped in a catch.");
    assert.ok(
      aborted > caught && aborted < written,
      "A failed lookup must abort before anything is written. Treating it " +
      "as unpaid is the mistake this action exists to prevent.",
    );
  });

  it("keeps the released order id instead of discarding it", () => {
    assert.match(
      callableSource("switchRaceRegistrationToMpesa"),
      /abandonedPaypalOrderId: orderId/,
      "The trail from a later PayPal query back to this registration must " +
      "survive the switch.",
    );
  });

  it("leaves the two callables the public checkout needs reachable", () => {
    for (const name of ["startRacePayPalOrder", "captureRacePayPalOrder"]) {
      const body = callableSource(name);
      for (const guard of AUTH_GUARDS) {
        assert.equal(
          body.includes(guard),
          false,
          `${name} must not require a signed-in caller (found "${guard}"). ` +
          "A participant paying their own entry fee is never signed in.",
        );
      }
    }
  });

  it("keeps the amount off the wire in both public callables", () => {
    for (const name of ["startRacePayPalOrder", "captureRacePayPalOrder"]) {
      const body = callableSource(name);
      assert.equal(
        /data\??\.(amount|feeKes|feeUsd|currency)\b/.test(body),
        false,
        `${name} must never read an amount or currency from the caller. ` +
        "Both are derived from the stored registration tier.",
      );
    }
  });

  it("still verifies every capture against the stored tier", () => {
    const body = callableSource("captureRacePayPalOrder");
    assert.match(body, /verifyRacePayment\(/);
    assert.match(body, /registration\.registrationTier/);
  });
});
