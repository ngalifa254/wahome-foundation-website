const test = require("node:test");
const assert = require("node:assert/strict");
const {
  FAKE_PAYPAL_FLAG,
  FAKE_PAYPAL_ON,
  fakePayPalAllowed,
  fakePayPalRefusal,
} = require("../lib/fakePayPalGuard.js");
const {
  createFakePayPalFetch,
  createMemoryStore,
} = require("../lib/fakePayPal.js");
const {
  capturePayPalOrder,
  createPayPalOrder,
  findPayPalCaptureIdByOrderId,
  getPayPalOrder,
} = require("../lib/paypalClient.js");
const {paypalOrderHasPayment} = require("../lib/racePricing.js");

/*
 * The guard. This is the whole reason the fake cannot reach production,
 * so it is tested condition by condition rather than only in the happy
 * case: every one of these has to fail closed on its own.
 */

/** The environment of a developer's machine with the fake switched on. */
const localEnv = () => ({
  FUNCTIONS_EMULATOR: "true",
  [FAKE_PAYPAL_FLAG]: FAKE_PAYPAL_ON,
});

test("the fake is allowed on an opted-in emulator in sandbox mode", () => {
  assert.equal(fakePayPalAllowed(localEnv(), "sandbox"), true);
  assert.equal(fakePayPalRefusal(localEnv(), "sandbox"), "");
});

test("PRODUCTION: a deployed function cannot use the fake", () => {
  /*
   * The real thing this protects against. A deployed Cloud Function has
   * no FUNCTIONS_EMULATOR, so even with the opt-in flag somehow present
   * in its environment and the mode left at its sandbox default, the
   * fake stays off.
   */
  const deployed = {[FAKE_PAYPAL_FLAG]: FAKE_PAYPAL_ON};
  assert.equal(fakePayPalAllowed(deployed, "sandbox"), false);
  assert.equal(fakePayPalAllowed(deployed, "live"), false);
  assert.equal(fakePayPalAllowed({}, "live"), false);
  assert.equal(fakePayPalAllowed({}, undefined), false);
  assert.match(
    fakePayPalRefusal(deployed, "sandbox"),
    /only runs under the Firebase emulator/,
  );
});

test("PRODUCTION: live mode refuses the fake even on the emulator", () => {
  // Belt and braces: pointing at real PayPal cannot be faked, whatever
  // the other two flags say, so the fake can never answer for real money.
  assert.equal(fakePayPalAllowed(localEnv(), "live"), false);
  assert.match(fakePayPalRefusal(localEnv(), "live"), /PAYPAL_MODE is live/);
});

test("the emulator alone is not enough: the flag must be set", () => {
  assert.equal(
    fakePayPalAllowed({FUNCTIONS_EMULATOR: "true"}, "sandbox"),
    false,
  );
  assert.match(
    fakePayPalRefusal({FUNCTIONS_EMULATOR: "true"}, "sandbox"),
    /is off/,
  );
});

test("the flag must be the exact opt-in value", () => {
  for (const value of ["true", "1", "yes", "ENABLED", "enabled ", ""]) {
    assert.equal(
      fakePayPalAllowed(
        {FUNCTIONS_EMULATOR: "true", [FAKE_PAYPAL_FLAG]: value},
        "sandbox",
      ),
      false,
      `"${value}" must not turn the fake on`,
    );
  }
});

test("a truthy-looking emulator value is not the string true", () => {
  assert.equal(
    fakePayPalAllowed(
      {FUNCTIONS_EMULATOR: "1", [FAKE_PAYPAL_FLAG]: FAKE_PAYPAL_ON},
      "sandbox",
    ),
    false,
  );
});

/*
 * The fake itself, driven through the real paypalClient. Every assertion
 * below runs our own order, capture and verification code; only the
 * network underneath it is fake.
 */

const credentials = (amount, reference) => ({
  clientId: "fake-id",
  clientSecret: "fake-secret",
  amount,
  currency: "USD",
  reference,
  description: "Miles for Minds",
});

/**
 * Creates an order through the real client against the fake network.
 *
 * @param {Function} fakeFetch The fake PayPal fetch.
 * @param {string} amount The amount to ask for.
 * @param {string} reference Our own reference for the payment.
 * @return {Promise<string>} The new order id.
 */
async function openOrder(fakeFetch, amount, reference) {
  const order = await createPayPalOrder(
    {...credentials(amount, reference), fetchImpl: fakeFetch},
    "sandbox",
  );
  return order.id;
}

test("pay: a full payment verifies and reports the right amount", async () => {
  const store = createMemoryStore();
  const fakeFetch = createFakePayPalFetch(store);
  const orderId = await openOrder(fakeFetch, "22.50", "MFM-G-0001");

  const captured = await capturePayPalOrder(
    {...credentials("22.50", "MFM-G-0001"), fetchImpl: fakeFetch},
    orderId,
    "sandbox",
  );

  assert.notEqual(captured, null, "our verification should accept this");
  const capture = captured.purchase_units[0].payments.captures[0];
  assert.equal(capture.amount.value, "22.50");
  assert.equal(capture.amount.currency_code, "USD");
  assert.equal(capture.status, "COMPLETED");
});

test("cancel: an unapproved order cannot be captured", async () => {
  const store = createMemoryStore();
  const fakeFetch = createFakePayPalFetch(store);
  const orderId = await openOrder(fakeFetch, "5.00", "REG-0001");
  const order = await store.read(orderId);
  await store.write({...order, outcome: "cancel"});

  // PayPal refuses it by name, and the refusal says which name.
  await assert.rejects(
    () => capturePayPalOrder(
      {...credentials("5.00", "REG-0001"), fetchImpl: fakeFetch},
      orderId,
      "sandbox",
    ),
    (error) => {
      assert.equal(error.name, "PayPalCaptureRefused");
      assert.equal(error.issue, "ORDER_NOT_APPROVED");
      assert.match(error.buyerMessage, /not approved/i);
      return true;
    },
  );
  // And no money moved, so the order is still open for another attempt.
  const after = await store.read(orderId);
  assert.equal(after.status, "CREATED");
  assert.equal(
    paypalOrderHasPayment(await getPayPalOrder(
      {...credentials("5.00", "REG-0001"), fetchImpl: fakeFetch},
      orderId,
      "sandbox",
    )),
    false,
  );
});

test("decline: the payment is refused and nothing is taken", async () => {
  const store = createMemoryStore();
  const fakeFetch = createFakePayPalFetch(store);
  const orderId = await openOrder(fakeFetch, "5.00", "REG-0002");
  const order = await store.read(orderId);
  await store.write({...order, outcome: "decline"});

  let diagnostics = null;
  // The buyer is told their card was declined, not that our amount was
  // wrong, and the mismatch diagnostics are never reached.
  await assert.rejects(
    () => capturePayPalOrder(
      {...credentials("5.00", "REG-0002"), fetchImpl: fakeFetch},
      orderId,
      "sandbox",
      (reported) => {
        diagnostics = reported;
      },
    ),
    (error) => {
      assert.equal(error.issue, "INSTRUMENT_DECLINED");
      assert.match(error.buyerMessage, /card was declined/i);
      assert.match(error.buyerMessage, /M-Pesa/);
      assert.ok(!/amount or currency/i.test(error.buyerMessage));
      return true;
    },
  );
  assert.equal(diagnostics, null,
    "a declined card is not an amount or currency mismatch");
  const after = await store.read(orderId);
  assert.equal(after.status, "CREATED");
  assert.equal(after.captureId, undefined);
});

test("wrong amount: verification refuses it and says why", async () => {
  const store = createMemoryStore();
  const fakeFetch = createFakePayPalFetch(store);
  const orderId = await openOrder(fakeFetch, "22.50", "MFM-G-0002");
  const order = await store.read(orderId);
  await store.write({...order, outcome: "wrong_amount"});

  let diagnostics = null;
  const captured = await capturePayPalOrder(
    {...credentials("22.50", "MFM-G-0002"), fetchImpl: fakeFetch},
    orderId,
    "sandbox",
    (reported) => {
      diagnostics = reported;
    },
  );

  // The important half: our code does not accept a payment for a figure
  // it did not ask for, however complete PayPal says the capture is.
  assert.equal(captured, null);
  assert.equal(diagnostics.matches.amount, false);
  assert.equal(diagnostics.expected.amount, "22.50");
  assert.equal(diagnostics.received.amount, "17.50");
  assert.equal(diagnostics.matches.currency, true);
  assert.equal(diagnostics.matches.reference, true);
});

test("lost connection: the money is taken and we never hear", async () => {
  const store = createMemoryStore();
  const fakeFetch = createFakePayPalFetch(store);
  const orderId = await openOrder(fakeFetch, "22.50", "MFM-G-0003");
  const order = await store.read(orderId);
  await store.write({...order, outcome: "lost_connection"});

  await assert.rejects(
    () => capturePayPalOrder(
      {...credentials("22.50", "MFM-G-0003"), fetchImpl: fakeFetch},
      orderId,
      "sandbox",
    ),
    /fetch failed/,
  );

  // PayPal holds the money even though our call failed, so the order has
  // to report as paid: this is what stops a withdrawal or a switch to
  // M-Pesa quietly discarding a payment that was really taken.
  const asPayPalHoldsIt = await getPayPalOrder(
    {...credentials("22.50", "MFM-G-0003"), fetchImpl: fakeFetch},
    orderId,
    "sandbox",
  );
  assert.equal(paypalOrderHasPayment(asPayPalHoldsIt), true);
});

test("lost connection is recoverable by the reconciliation search", async () => {
  const store = createMemoryStore();
  const fakeFetch = createFakePayPalFetch(store);
  const orderId = await openOrder(fakeFetch, "22.50", "MFM-G-0004");
  const order = await store.read(orderId);
  await store.write({...order, outcome: "lost_connection"});
  await assert.rejects(() => capturePayPalOrder(
    {...credentials("22.50", "MFM-G-0004"), fetchImpl: fakeFetch},
    orderId,
    "sandbox",
  ));

  // The route back: the same search the admin reconciliation tools use.
  const captureId = await findPayPalCaptureIdByOrderId(
    {...credentials("22.50", "MFM-G-0004"), fetchImpl: fakeFetch},
    orderId,
    "sandbox",
  );
  const stored = await store.read(orderId);
  assert.equal(captureId, stored.captureId);
});

test("a second capture does not charge twice", async () => {
  const store = createMemoryStore();
  const fakeFetch = createFakePayPalFetch(store);
  const orderId = await openOrder(fakeFetch, "5.00", "REG-0003");
  const input = {...credentials("5.00", "REG-0003"), fetchImpl: fakeFetch};

  const first = await capturePayPalOrder(input, orderId, "sandbox");
  const firstCapture = first.purchase_units[0].payments.captures[0].id;

  // PayPal answers 422 to a repeat; our client re-reads the order so a
  // retry can verify the payment already taken instead of taking another.
  const second = await capturePayPalOrder(input, orderId, "sandbox");
  assert.notEqual(second, null);
  assert.equal(
    second.purchase_units[0].payments.captures[0].id,
    firstCapture,
    "the same capture, so the buyer was charged once",
  );
});

test("an order the fake never issued is not found", async () => {
  const fakeFetch = createFakePayPalFetch(createMemoryStore());
  await assert.rejects(
    () => getPayPalOrder(
      {...credentials("5.00", "REG-0004"), fetchImpl: fakeFetch},
      "FAKE-ORDER-NOPE",
      "sandbox",
    ),
    /not found/,
  );
});

test("the fake never answers a live PayPal URL", async () => {
  /*
   * The fake is chosen by the guard, not by the URL, but it is worth
   * stating that it is a stand-in for one base URL and knows nothing
   * about any other path it might be handed.
   */
  const fakeFetch = createFakePayPalFetch(createMemoryStore());
  const response = await fakeFetch(
    "https://api-m.paypal.com/v1/some/other/thing",
    {method: "GET"},
  );
  assert.equal(response.status, 404);
});
