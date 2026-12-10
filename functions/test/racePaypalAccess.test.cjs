const test = require("node:test");
const assert = require("node:assert/strict");

// Only talk to a Firestore emulator. When no emulator is configured, point at
// a closed port so a stray read fails instead of reaching a real project.
const emulatorConfigured = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
process.env.FIRESTORE_EMULATOR_HOST =
  process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:9";
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT ||
  "wahome-foundation-dev";

const {
  captureRacePayPalOrder,
  getRacePaymentStatus,
  startRacePayPalOrder,
  RACE_PAYPAL_CLOSED_MESSAGE,
} = require("../lib/index.js");

/**
 * Invokes a callable and returns the error it threw.
 * @param {object} fn The callable to run.
 * @param {object} request The request passed to the handler.
 * @return {Promise<Error>} The thrown error.
 */
async function callAndCatch(fn, request) {
  try {
    await fn.run(request);
  } catch (error) {
    return error;
  }
  throw new Error("expected the callable to reject, but it returned");
}

const registrationRequest = {
  data: {registrationId: "any-registration", orderId: "ANYORDER01"},
  auth: undefined,
  rawRequest: {headers: {}},
};

// An unauthenticated caller is rejected before any Firestore or PayPal work,
// so these run without an emulator.
test("startRacePayPalOrder is closed to everyone, authenticated or not", async () => {
  for (const auth of [undefined, {uid: "some-admin"}]) {
    const error = await callAndCatch(startRacePayPalOrder, {
      ...registrationRequest,
      auth,
    });
    assert.equal(error.code, "failed-precondition");
    assert.match(error.message, /M-Pesa Paybill/);
    assert.equal(error.message, RACE_PAYPAL_CLOSED_MESSAGE);
  }
});

test("captureRacePayPalOrder rejects an unauthenticated call", async () => {
  const error = await callAndCatch(captureRacePayPalOrder, registrationRequest);
  assert.equal(error.code, "unauthenticated");
  assert.match(error.message, /administrator account/i);
});

test("getRacePaymentStatus rejects an unauthenticated call", async () => {
  const error = await callAndCatch(getRacePaymentStatus, {
    ...registrationRequest,
    data: {registrationId: "any-registration"},
  });
  assert.equal(error.code, "unauthenticated");
  assert.match(error.message, /administrator account/i);
});

// The admin path needs the admins/ and eventRegistrations/ documents, so it
// runs only when FIRESTORE_EMULATOR_HOST was already set by the caller.
test("an admin can capture a race PayPal order", {
  skip: emulatorConfigured ? false : "set FIRESTORE_EMULATOR_HOST to run",
}, async () => {
  const admin = require("firebase-admin");
  const db = admin.firestore();
  const uid = "race-paypal-access-test-admin";
  const registrationId = "race-paypal-access-test-registration";
  await db.doc(`admins/${uid}`).set({role: "staff"});
  // Already verified, so the handler returns before it calls PayPal.
  await db.collection("eventRegistrations").doc(registrationId).set({
    eventSlug: "miles-for-minds-2027",
    registrationTier: "VIP",
    paymentStatus: "verified",
    paymentReceipt: "RECEIPT-TEST-1",
    paypalOrderId: "ANYORDER01",
  });

  const result = await captureRacePayPalOrder.run({
    data: {registrationId, orderId: "ANYORDER01"},
    auth: {uid},
    rawRequest: {headers: {}},
  });
  assert.deepEqual(result, {
    paymentStatus: "verified",
    paymentReceipt: "RECEIPT-TEST-1",
  });

  // A signed-in non-admin is still refused.
  const nonAdmin = await callAndCatch(captureRacePayPalOrder, {
    data: {registrationId, orderId: "ANYORDER01"},
    auth: {uid: "race-paypal-access-test-visitor"},
    rawRequest: {headers: {}},
  });
  assert.equal(nonAdmin.code, "permission-denied");

  await db.doc(`admins/${uid}`).delete();
  await db.collection("eventRegistrations").doc(registrationId).delete();
});
