/*
 * Drives the eight PayPal scenarios end to end against the emulator.
 *
 * It calls the real callables over HTTP, exactly as the browser does,
 * and reads the resulting records with the Admin SDK. Only the network
 * beneath our Cloud Functions is fake, so order creation, capture,
 * amount verification, reconciliation and confirmation are all the
 * real code paths.
 *
 * Run with the emulators up:
 *   node functions/scripts/fake-paypal-scenarios.cjs
 */

const {initializeApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
}
const projectId = "wahome-foundation-dev";
const region = "africa-south1";
const base =
  `http://127.0.0.1:5001/${projectId}/${region}`;

initializeApp({projectId});
const db = getFirestore();

const results = [];
let currentScenario = "";

/**
 * Records one check under the scenario being run.
 *
 * @param {boolean} ok Whether the check held.
 * @param {string} detail What was checked.
 */
function check(ok, detail) {
  results.push({scenario: currentScenario, ok, detail});
  console.log(`   ${ok ? "PASS" : "FAIL"}  ${detail}`);
}

let adminToken = "";

/**
 * Signs in the seeded local admin against the Auth emulator.
 *
 * Staff actions — switching rails, withdrawing a member, running a
 * reconciliation — are admin-only, so the harness has to be the admin
 * for them, exactly as the register is.
 *
 * @return {Promise<void>} Resolves once a token is held.
 */
async function signInAsAdmin() {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
  const response = await fetch(
    `http://${host}/identitytoolkit.googleapis.com/v1/accounts:` +
    `signInWithPassword?key=fake-api-key`, {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({
        email: "admin.local@example.test",
        password: "LocalAdmin!2026",
        returnSecureToken: true,
      }),
    });
  const payload = await response.json();
  if (!payload.idToken) {
    throw new Error(`Could not sign in the local admin: ${
      JSON.stringify(payload.error || payload)}`);
  }
  adminToken = payload.idToken;
}

/**
 * Calls a Cloud Function callable over HTTP, as the browser would.
 *
 * @param {string} name The callable's exported name.
 * @param {object} data Its payload.
 * @param {boolean} asAdmin Whether to send the admin token.
 * @return {Promise<object>} The callable's result or error.
 */
async function call(name, data, asAdmin = false) {
  const response = await fetch(`${base}/${name}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(asAdmin ? {authorization: `Bearer ${adminToken}`} : {}),
    },
    body: JSON.stringify({data}),
  });
  const payload = await response.json();
  if (payload.error) {
    const error = new Error(payload.error.message);
    error.status = payload.error.status;
    throw error;
  }
  return payload.result;
}

/** A participant row for the group form. */
const participant = (name, index) => ({
  participantName: name,
  participantAge: 25 + index,
  gender: index % 2 ? "male" : "female",
  raceCategory: "10k",
  registrationTier: "Regular",
});

/**
 * Registers a group of five Regular runners paying by PayPal.
 *
 * @param {string} label A label making the group easy to spot.
 * @return {Promise<object>} The registerEventGroup result.
 */
async function registerGroup(label) {
  return call("registerEventGroup", {
    submissionId: `fake-paypal-${label}-${Date.now()}`,
    groupName: `Fake PayPal ${label}`,
    contactName: `Contact ${label}`,
    contactEmail: `fake.${label.toLowerCase()}@example.test`,
    contactPhone: "0722333444",
    contactIsRunning: false,
    paymentMethod: "paypal",
    permissionConfirmed: true,
    privacyNoticeAccepted: true,
    futureEventUpdates: false,
    participants: [
      "Amina Hassan", "Brian Kimani", "Cynthia Wairimu",
      "David Omondi", "Esther Njoki",
    ].map(participant),
    turnstileToken: "emulator",
  });
}

/**
 * Registers one Regular individual paying by PayPal.
 *
 * @param {string} label A label making the entry easy to spot.
 * @return {Promise<object>} The registerEvent result.
 */
async function registerIndividual(label) {
  return call("registerEvent", {
    participantName: `Fake PayPal ${label}`,
    participantAge: 30,
    gender: "female",
    raceCategory: "10k",
    registrationTier: "Regular",
    contactEmail: `fake.ind.${label.toLowerCase()}@example.test`,
    contactPhone: "0712345678",
    paymentMethod: "paypal",
    privacyNoticeAccepted: true,
    futureEventUpdates: false,
    turnstileToken: "emulator",
  });
}

/** Tells the fake PayPal what to do with an order. */
const decide = (orderId, outcome) =>
  call("fakePayPalDecide", {orderId, outcome});

/**
 * Runs one scenario, catching anything it throws.
 *
 * @param {string} name The scenario's name.
 * @param {Function} body The scenario.
 */
async function scenario(name, body) {
  currentScenario = name;
  console.log(`\n== ${name}`);
  try {
    await body();
  } catch (error) {
    check(false, `threw unexpectedly: ${error.message}`);
  }
}

/** Runs every scenario and prints the table. */
async function main() {
  await signInAsAdmin();
  // 1. GROUP PAY -----------------------------------------------------
  await scenario("1. Group of 5 Regular pays USD 22.50", async () => {
    const group = await registerGroup("Pay");
    check(group.total === 22.5 && group.currency === "USD",
      `priced at USD ${group.total} (expected 22.50)`);
    const order = await call("startRacePayPalOrder", {groupId: group.groupId});
    await decide(order.orderId, "pay");
    const captured = await call("captureRacePayPalOrder", {
      groupId: group.groupId, orderId: order.orderId,
    });
    check(captured.paymentStatus === "verified",
      `group reports ${captured.paymentStatus}`);

    const saved = await db.collection("raceGroups").doc(group.groupId).get();
    check(saved.data().paymentStatus === "verified",
      "the group record is verified");
    const members = await db.collection("eventRegistrations")
      .where("groupId", "==", group.groupId).get();
    const verified = members.docs
      .filter((d) => d.data().paymentStatus === "verified").length;
    check(verified === 5, `${verified} of 5 members confirmed`);
    const total = members.docs
      .reduce((sum, d) => sum + (d.data().amount || 0), 0);
    check(Math.abs(total - 22.5) < 0.001,
      `member shares sum to USD ${total.toFixed(2)}`);
  });

  // 2. INDIVIDUAL PAY ------------------------------------------------
  await scenario("2. One Regular individual pays USD 5.00", async () => {
    const reg = await registerIndividual("Pay");
    const order = await call("startRacePayPalOrder", {
      registrationId: reg.registrationId,
    });
    await decide(order.orderId, "pay");
    const captured = await call("captureRacePayPalOrder", {
      registrationId: reg.registrationId, orderId: order.orderId,
    });
    check(captured.paymentStatus === "verified",
      `registration reports ${captured.paymentStatus}`);
    const saved = await db.collection("eventRegistrations")
      .doc(reg.registrationId).get();
    check(saved.data().amount === 5 && saved.data().currency === "USD",
      `stored USD ${saved.data().amount} (expected 5.00)`);
    check(Boolean(saved.data().paypalCaptureId), "a capture id was stored");
  });

  // 3. CANCEL, THEN RETRY --------------------------------------------
  await scenario("3. Cancel, then retry and pay", async () => {
    const group = await registerGroup("Cancel");
    const first = await call("startRacePayPalOrder", {
      groupId: group.groupId,
    });
    await decide(first.orderId, "cancel");
    // The buyer closes the window: our capture is never called, exactly
    // as with real PayPal. The group must still be pending and payable.
    let saved = await db.collection("raceGroups").doc(group.groupId).get();
    check(saved.data().paymentStatus === "pending",
      "after cancelling, the group is still pending");

    const retry = await call("startRacePayPalOrder", {groupId: group.groupId});
    check(Boolean(retry.orderId), "a retry starts an order again");
    await decide(retry.orderId, "pay");
    const captured = await call("captureRacePayPalOrder", {
      groupId: group.groupId, orderId: retry.orderId,
    });
    check(captured.paymentStatus === "verified",
      "the retry pays successfully");
    saved = await db.collection("raceGroups").doc(group.groupId).get();
    check(saved.data().participantCount === 5,
      "the group was never re-entered: still 5 participants");
  });

  // 4. SWITCH TO M-PESA ----------------------------------------------
  await scenario("4. Switch an unpaid PayPal group to M-Pesa", async () => {
    const group = await registerGroup("Switch");
    const order = await call("startRacePayPalOrder", {groupId: group.groupId});
    await decide(order.orderId, "cancel");
    const switched = await call("switchRaceRegistrationToMpesa", {
      groupId: group.groupId,
    }, true);
    check(switched.paymentMethod === "mpesa",
      `now paying by ${switched.paymentMethod}`);
    const saved = await db.collection("raceGroups").doc(group.groupId).get();
    const data = saved.data();
    check(data.currency === "KES" && Math.abs(data.total - 2250) < 0.001,
      `re-priced server-side to KES ${data.total} (expected 2,250)`);
    check(data.abandonedPaypalOrderId === order.orderId,
      "the old PayPal order was released, not left usable");
  });

  // 5. DECLINED -------------------------------------------------------
  await scenario("5. Payment declined", async () => {
    const reg = await registerIndividual("Decline");
    const order = await call("startRacePayPalOrder", {
      registrationId: reg.registrationId,
    });
    await decide(order.orderId, "decline");
    let refused = false;
    try {
      await call("captureRacePayPalOrder", {
        registrationId: reg.registrationId, orderId: order.orderId,
      });
    } catch (error) {
      refused = true;
      check(true, `refused: "${error.message}"`);
    }
    check(refused, "the declined payment was not accepted");
    const saved = await db.collection("eventRegistrations")
      .doc(reg.registrationId).get();
    check(saved.data().paymentStatus === "pending",
      "the registration is still pending, not confirmed");
    check(!saved.data().paypalCaptureId, "no capture id was recorded");
  });

  // 6. WRONG AMOUNT ---------------------------------------------------
  await scenario("6. PayPal takes the wrong amount", async () => {
    const group = await registerGroup("WrongAmount");
    const order = await call("startRacePayPalOrder", {groupId: group.groupId});
    await decide(order.orderId, "wrong_amount");
    let refused = false;
    try {
      await call("captureRacePayPalOrder", {
        groupId: group.groupId, orderId: order.orderId,
      });
    } catch (error) {
      refused = true;
      check(true, `refused: "${error.message}"`);
    }
    check(refused, "a payment for the wrong figure was not accepted");
    const saved = await db.collection("raceGroups").doc(group.groupId).get();
    check(saved.data().paymentStatus !== "verified",
      "the group was NOT confirmed on a mismatched amount");
    const members = await db.collection("eventRegistrations")
      .where("groupId", "==", group.groupId).get();
    const anyVerified = members.docs
      .some((d) => d.data().paymentStatus === "verified");
    check(!anyVerified, "no member was confirmed either");
  });

  // 7. LOST CONNECTION ------------------------------------------------
  await scenario("7. Pay but lose connection, then reconcile", async () => {
    const group = await registerGroup("LostConnection");
    const order = await call("startRacePayPalOrder", {groupId: group.groupId});
    await decide(order.orderId, "lost_connection");
    let failed = false;
    try {
      await call("captureRacePayPalOrder", {
        groupId: group.groupId, orderId: order.orderId,
      });
    } catch (error) {
      failed = true;
      check(true, `the capture call failed: "${error.message}"`);
    }
    check(failed, "the dropped connection surfaced as a failure");
    let saved = await db.collection("raceGroups").doc(group.groupId).get();
    check(saved.data().paymentStatus === "pending",
      "the group is pending even though the money was taken");

    // The money is real at PayPal's end, so switching rails must refuse.
    let switchRefused = false;
    try {
      await call("switchRaceRegistrationToMpesa", {groupId: group.groupId},
        true);
    } catch (error) {
      switchRefused = true;
      check(/already taken a payment/.test(error.message),
        `switching to M-Pesa refused by the payment guard: "${
          error.message}"`);
    }
    check(switchRefused,
      "a paid-but-unrecorded group cannot be switched away");

    // The route back: the reconciliation the admin register offers.
    const reconciled = await call("reconcileRacePayPalCapture", {
      groupId: group.groupId, orderId: order.orderId,
    }, true);
    check(reconciled.paymentStatus === "verified",
      "reconciliation found the payment and confirmed the group");
    saved = await db.collection("raceGroups").doc(group.groupId).get();
    check(saved.data().paymentStatus === "verified",
      "the group record is now verified");
    const members = await db.collection("eventRegistrations")
      .where("groupId", "==", group.groupId).get();
    const verified = members.docs
      .filter((d) => d.data().paymentStatus === "verified").length;
    check(verified === 5, `${verified} of 5 members confirmed`);
  });

  // 8. PAYING AN OLD ORDER --------------------------------------------
  await scenario("8. Paying an order that is no longer current", async () => {
    const group = await registerGroup("OldOrder");
    const stale = await call("startRacePayPalOrder", {groupId: group.groupId});

    // Withdrawing a member re-prices the group, which must make the open
    // order unusable: its amount no longer matches what is owed.
    const members = await db.collection("eventRegistrations")
      .where("groupId", "==", group.groupId).get();
    const victim = members.docs[0].id;
    const preview = await call("previewRaceGroupWithdrawal", {
      groupId: group.groupId, registrationId: victim,
    }, true);
    await call("withdrawRaceGroupMember", {
      groupId: group.groupId,
      registrationId: victim,
      fingerprint: preview.fingerprint,
    }, true);

    const saved = await db.collection("raceGroups").doc(group.groupId).get();
    check(Math.abs(saved.data().total - 18) < 0.001,
      `re-priced to USD ${saved.data().total} (expected 18.00)`);

    await decide(stale.orderId, "pay");
    let refused = false;
    try {
      await call("captureRacePayPalOrder", {
        groupId: group.groupId, orderId: stale.orderId,
      });
    } catch (error) {
      refused = true;
      check(true, `refused: "${error.message}"`);
    }
    check(refused, "the old order was refused before any capture");

    const fakeOrder = await db.collection("fakePaypalOrders")
      .doc(stale.orderId).get();
    check(fakeOrder.exists && fakeOrder.data().status === "CREATED",
      "no money was taken against the old order");
  });

  // SUMMARY ------------------------------------------------------------
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${"=".repeat(64)}`);
  const byScenario = new Map();
  for (const r of results) {
    const entry = byScenario.get(r.scenario) ?? {pass: 0, fail: 0};
    entry[r.ok ? "pass" : "fail"] += 1;
    byScenario.set(r.scenario, entry);
  }
  for (const [name, {pass, fail}] of byScenario) {
    console.log(`${fail ? "FAIL" : "PASS"}  ${name}  (${pass} checks` +
      `${fail ? `, ${fail} failed` : ""})`);
  }
  console.log(`${"=".repeat(64)}`);
  console.log(
    `${results.length - failed.length} of ${results.length} checks passed.`,
  );
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error("Harness failed:", error);
  process.exit(1);
});
