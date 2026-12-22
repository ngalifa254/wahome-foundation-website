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

const AUTH_GUARDS = [
  "requirePaymentAdmin",
  "requireRegistrationStaff",
  "unauthenticated",
  "admins/",
];

describe("race PayPal callable access", () => {
  it("lets only payment admins read a registration's payment status", () => {
    const body = callableSource("getRacePaymentStatus");
    assert.match(
      body,
      /requirePaymentAdmin\(request\.auth\?\.uid\)/,
      "getRacePaymentStatus must stay staff-only: a registration id alone " +
      "should not reveal whether that registration was paid.",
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
