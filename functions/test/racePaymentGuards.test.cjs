const test = require("node:test");
const assert = require("node:assert/strict");
const {
  checkOrderUsable,
  reconciliationFields,
} = require("../lib/racePaymentGuards.js");

const currentOrder = "ORDER-CURRENT";

/**
 * A pending group holding a current PayPal order for 22.50.
 * @param {object} overrides Fields to change.
 * @return {object} The stored group fields.
 */
function group(overrides = {}) {
  return {
    registrationStatus: "active",
    paymentStatus: "pending",
    paypalOrderId: currentOrder,
    paypalOrderAmountUsd: 22.5,
    ...overrides,
  };
}

/**
 * Captures only if the guard allows it, and records whether it ran.
 *
 * This is the shape the callable uses: the guard decides first, and PayPal is
 * only asked afterwards. The spy proves no capture is attempted on refusal.
 * @param {object} subject The stored group or registration.
 * @param {string} orderId The order the browser sent.
 * @param {number} expected The current total.
 * @return {object} Whether it captured, and the refusal reason if not.
 */
function attemptCapture(subject, orderId, expected) {
  let captureCalled = false;
  const usability = checkOrderUsable(subject, orderId, expected);
  if (!usability.usable) {
    return {captureCalled, usable: false, reason: usability.reason};
  }
  captureCalled = true;
  return {captureCalled, usable: true};
}

test("a current order for the current total may be captured", () => {
  const result = checkOrderUsable(group(), currentOrder, 22.5);
  assert.equal(result.usable, true);
  assert.equal(result.reason, undefined);
});

test("a released order is refused before any capture is attempted", () => {
  const released = group({
    paypalOrderId: "ORDER-NEW",
    abandonedPaypalOrderId: "ORDER-OLD",
  });
  const result = attemptCapture(released, "ORDER-OLD", 22.5);
  assert.equal(result.usable, false);
  assert.equal(result.reason, "released-order");
  assert.equal(result.captureCalled, false, "PayPal must not be called");
});

test("an order for an old total is refused before any capture", () => {
  // The group was re-priced after a withdrawal: the saved order is stale.
  const repriced = group({paypalOrderAmountUsd: 22.5});
  const result = attemptCapture(repriced, currentOrder, 18);
  assert.equal(result.usable, false);
  assert.equal(result.reason, "amount-changed");
  assert.equal(result.captureCalled, false, "PayPal must not be called");
});

test("a cancelled group's order is refused before any capture", () => {
  const cancelled = group({registrationStatus: "cancelled"});
  const result = attemptCapture(cancelled, currentOrder, 22.5);
  assert.equal(result.usable, false);
  assert.equal(result.reason, "cancelled");
  assert.equal(result.captureCalled, false, "PayPal must not be called");
});

test("an unknown or absent order is refused", () => {
  assert.equal(
    checkOrderUsable(group(), "ORDER-SOMEONE-ELSE", 22.5).reason,
    "unknown-order",
  );
  assert.equal(
    checkOrderUsable(group({paypalOrderId: undefined}), currentOrder, 22.5)
      .reason,
    "unknown-order",
  );
  assert.equal(
    checkOrderUsable(group(), "", 22.5).reason,
    "unknown-order",
  );
});

test("every refusal carries a message a visitor can act on", () => {
  const refusals = [
    checkOrderUsable(group({registrationStatus: "cancelled"}), currentOrder),
    checkOrderUsable(
      group({abandonedPaypalOrderId: "ORDER-OLD"}), "ORDER-OLD",
    ),
    checkOrderUsable(group(), "OTHER"),
    checkOrderUsable(group(), currentOrder, 99),
  ];
  for (const refusal of refusals) {
    assert.equal(refusal.usable, false);
    assert.ok(
      typeof refusal.message === "string" && refusal.message.length > 20,
      "a refusal must explain itself",
    );
  }
});

test("a legacy order with no stored amount is not treated as changed", () => {
  // Legacy race orders predate paypalOrderAmountUsd and are checked against
  // the legacy figure elsewhere, so an absent amount is not a mismatch.
  const legacy = group({paypalOrderAmountUsd: undefined});
  assert.equal(checkOrderUsable(legacy, currentOrder, 8).usable, true);
});

test("the amount check is skipped when no total is supplied", () => {
  assert.equal(checkOrderUsable(group(), currentOrder).usable, true);
});

test("money that arrives anyway is flagged, never ignored", () => {
  const fields = reconciliationFields(
    "CAPTURE-1", "A capture arrived for an old total.", 22.5, "USD",
  );
  assert.equal(fields.paymentReconciliationRequired, true);
  assert.equal(fields.paymentReconciliationCaptureId, "CAPTURE-1");
  assert.equal(fields.paymentReconciliationAmount, 22.5);
  assert.equal(fields.paymentReconciliationCurrency, "USD");
  assert.match(fields.paymentReconciliationReason, /old total/);
  // Never a verified status: only staff resolve a flagged payment.
  assert.equal("paymentStatus" in fields, false);
});

test("a flagged payment records nulls rather than guessing", () => {
  const fields = reconciliationFields("CAPTURE-2", "Cancelled group.");
  assert.equal(fields.paymentReconciliationAmount, null);
  assert.equal(fields.paymentReconciliationCurrency, null);
});
