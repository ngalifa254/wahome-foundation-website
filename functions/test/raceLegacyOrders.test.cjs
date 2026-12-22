const test = require("node:test");
const assert = require("node:assert/strict");
const {
  expectedRaceCaptureUsd,
  isLegacyRaceOrder,
  verifyRacePayment,
} = require("../lib/racePricing.js");

/**
 * Builds a mocked PayPal capture as the capture client would return it.
 * @param {string} value The captured amount.
 * @param {string} currency The captured currency.
 * @param {string} registrationId The registration the capture refers to.
 * @return {object} The mocked capture.
 */
function capture(value, currency, registrationId) {
  return {
    id: "capture-1",
    status: "COMPLETED",
    reference_id: registrationId,
    amount: {currency_code: currency, value},
  };
}

/**
 * Runs verifyRacePayment with a mocked PayPal capture.
 * @param {object} registration The stored registration fields.
 * @param {object} paypalCapture The mocked capture to return.
 * @return {Promise<object>} The verification result.
 */
function verifyWith(registration, paypalCapture) {
  const expected = expectedRaceCaptureUsd(registration);
  return verifyRacePayment(
    registration.registrationTier,
    "reg-1",
    registration.paypalOrderId,
    async (input) => {
      assert.equal(input.amount, expected);
      return paypalCapture;
    },
    expected,
  );
}

const legacyVip = {registrationTier: "VIP", paypalOrderId: "ORDER-1"};
const legacyRegular = {registrationTier: "Regular", paypalOrderId: "ORDER-2"};
const newVvip = {
  registrationTier: "VVIP",
  paypalOrderId: "ORDER-3",
  paypalOrderAmountUsd: 15,
};

test("a legacy order is recognised only when it has an order and no stored amount", () => {
  assert.equal(isLegacyRaceOrder(legacyVip), true);
  assert.equal(isLegacyRaceOrder(newVvip), false);
  assert.equal(
    isLegacyRaceOrder({registrationTier: "VIP", paypalOrderId: null}),
    false,
  );
});

test("a legacy order at 8.00 USD is accepted and keeps the tier KES price", async () => {
  const vip = await verifyWith(legacyVip, capture("8.00", "USD", "reg-1"));
  assert.deepEqual(vip.paymentFields, {feeKes: 1000, feeUsd: 8});

  const regular = await verifyWith(
    legacyRegular,
    capture("8.00", "USD", "reg-1"),
  );
  assert.deepEqual(regular.paymentFields, {feeKes: 500, feeUsd: 8});
});

test("a legacy order at any other amount or currency is rejected", async () => {
  for (const paypalCapture of [
    // Current tier prices: a legacy order must still be exactly 8.00.
    capture("5.00", "USD", "reg-1"),
    capture("15.00", "USD", "reg-1"),
    capture("7.99", "USD", "reg-1"),
    capture("8.00", "KES", "reg-1"),
    capture("1000.00", "KES", "reg-1"),
  ]) {
    await assert.rejects(
      verifyWith(legacyVip, paypalCapture),
      /did not match this registration package/,
    );
  }
});

test("a new order at its tier price is accepted", async () => {
  const result = await verifyWith(newVvip, capture("15.00", "USD", "reg-1"));
  assert.deepEqual(result.paymentFields, {feeKes: 1500, feeUsd: 15});
});

// 8.00 is the legacy allowance: a new order must not inherit it.
test("a new order at the wrong amount is rejected", async () => {
  await assert.rejects(
    verifyWith(newVvip, capture("8.00", "USD", "reg-1")),
    /did not match this registration package/,
  );
});

/*
 * Releasing an abandoned PayPal order back to M-Pesa turns on one question:
 * did that order ever take money? These cover the shapes PayPal answers with.
 */
const {paypalOrderHasPayment} = require("../lib/racePricing.js");

test("an order PayPal reports as completed counts as paid", () => {
  assert.equal(paypalOrderHasPayment({status: "COMPLETED"}), true);
  // PayPal has used lower case in places; the check must not depend on it.
  assert.equal(paypalOrderHasPayment({status: "completed"}), true);
});

test("an order carrying any capture counts as paid, whatever its status", () => {
  assert.equal(
    paypalOrderHasPayment({
      status: "APPROVED",
      purchase_units: [{payments: {captures: [{id: "capture-1"}]}}],
    }),
    true,
  );
  // A capture in a later purchase unit must not be missed.
  assert.equal(
    paypalOrderHasPayment({
      status: "CREATED",
      purchase_units: [{}, {payments: {captures: [{id: "capture-2"}]}}],
    }),
    true,
  );
});

test("an order that was never paid can be released", () => {
  for (const order of [
    {status: "CREATED"},
    {status: "APPROVED"},
    {status: "VOIDED"},
    {status: "APPROVED", purchase_units: []},
    {status: "APPROVED", purchase_units: [{payments: {captures: []}}]},
    {status: "APPROVED", purchase_units: [{}]},
    {},
  ]) {
    assert.equal(paypalOrderHasPayment(order), false);
  }
});

test("a missing order is not treated as paid, and does not throw", () => {
  assert.equal(paypalOrderHasPayment(null), false);
  assert.equal(paypalOrderHasPayment(undefined), false);
});
