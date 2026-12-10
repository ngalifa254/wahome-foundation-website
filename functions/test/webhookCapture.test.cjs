const test = require("node:test");
const assert = require("node:assert/strict");
const {isSupportedWebhookCapture} = require("../lib/webhookCapture.js");

// The webhook returns before any Firestore access when this is false, so a
// capture that fails here writes nothing.
test("a KES capture is not supported, so the webhook writes nothing", () => {
  assert.equal(isSupportedWebhookCapture({
    id: "cap-kes",
    status: "COMPLETED",
    amount: {value: "1000.00", currency_code: "KES"},
  }), false);
});

test("a capture with no amount is not supported, so the webhook writes nothing", () => {
  assert.equal(isSupportedWebhookCapture({
    id: "cap-no-amount",
    status: "COMPLETED",
    amount: {currency_code: "USD"},
  }), false);
  assert.equal(isSupportedWebhookCapture({
    id: "cap-no-amount-2",
    status: "COMPLETED",
  }), false);
});

test("a capture without an id or not completed is not supported", () => {
  assert.equal(isSupportedWebhookCapture({
    status: "COMPLETED",
    amount: {value: "8.00", currency_code: "USD"},
  }), false);
  assert.equal(isSupportedWebhookCapture({
    id: "cap-pending",
    status: "PENDING",
    amount: {value: "8.00", currency_code: "USD"},
  }), false);
  assert.equal(isSupportedWebhookCapture(undefined), false);
});

test("a completed USD capture with an amount is supported", () => {
  assert.equal(isSupportedWebhookCapture({
    id: "cap-usd",
    status: "COMPLETED",
    amount: {value: "8.00", currency_code: "USD"},
  }), true);
});
