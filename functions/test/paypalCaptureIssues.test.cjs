"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ALREADY_CAPTURED,
  describePayPalCaptureFailure,
  payPalIssueCode,
  PayPalCaptureRefused,
} = require("../lib/paypalCaptureIssues");
const {capturePayPalOrder} = require("../lib/paypalClient");

/*
 * The body live PayPal returns for a declined card. The reason sits in
 * details[0].issue; name is only the HTTP status spelled out.
 */
const DECLINED_BODY = {
  name: "UNPROCESSABLE_ENTITY",
  message: "The requested action could not be performed.",
  details: [{
    issue: "INSTRUMENT_DECLINED",
    description: "The instrument presented was either declined by the " +
      "processor or bank, or it cannot be used for this payment.",
  }],
};

const ALREADY_BODY = {
  name: "UNPROCESSABLE_ENTITY",
  details: [{issue: ALREADY_CAPTURED, description: "Order already captured."}],
};

test("the issue is read out of details, not out of name", () => {
  assert.equal(payPalIssueCode(DECLINED_BODY), "INSTRUMENT_DECLINED");
});

test("UNPROCESSABLE_ENTITY alone is not an issue", () => {
  assert.equal(payPalIssueCode({name: "UNPROCESSABLE_ENTITY"}), "");
  assert.equal(payPalIssueCode({}), "");
  assert.equal(payPalIssueCode(null), "");
});

test("an issue sent in name is still found", () => {
  assert.equal(
    payPalIssueCode({name: "INSTRUMENT_DECLINED"}),
    "INSTRUMENT_DECLINED",
  );
});

test("a declined card is described as a declined card", () => {
  const failure = describePayPalCaptureFailure(DECLINED_BODY);
  assert.equal(failure.issue, "INSTRUMENT_DECLINED");
  // The three things the buyer has to be told.
  assert.match(failure.buyerMessage, /card was declined/i);
  assert.match(failure.buyerMessage, /not been charged/i);
  assert.match(failure.buyerMessage, /M-Pesa/);
  // And never the old, misleading reason.
  assert.ok(!/amount or currency/i.test(failure.buyerMessage));
  assert.match(failure.adminReason, /declined by the bank or card processor/i);
});

test("an unapproved order is not called a declined card", () => {
  const failure = describePayPalCaptureFailure({
    name: "UNPROCESSABLE_ENTITY",
    details: [{issue: "ORDER_NOT_APPROVED"}],
  });
  assert.match(failure.buyerMessage, /not approved/i);
  assert.ok(!/declined/i.test(failure.buyerMessage));
  assert.match(failure.adminReason, /did not approve/i);
});

test("an unknown issue still says no money moved, and names the code", () => {
  const failure = describePayPalCaptureFailure({
    name: "UNPROCESSABLE_ENTITY",
    details: [{issue: "CARD_EXPIRED"}],
  });
  assert.match(failure.buyerMessage, /not been charged/i);
  assert.match(failure.buyerMessage, /M-Pesa/);
  assert.match(failure.adminReason, /CARD_EXPIRED/);
});

test("every refusal tells the buyer no money moved", () => {
  for (const issue of [
    "INSTRUMENT_DECLINED", "TRANSACTION_REFUSED", "ORDER_NOT_APPROVED",
    "PAYER_ACTION_REQUIRED", "ORDER_EXPIRED", "SOMETHING_NEW", "",
  ]) {
    const failure = describePayPalCaptureFailure(
      issue ? {details: [{issue}]} : {},
    );
    assert.match(failure.buyerMessage, /not been charged|nothing has been/i,
      `${issue || "(no issue)"} must say no money moved`);
    assert.match(failure.adminReason, /Nothing was captured|Check PayPal/,
      `${issue || "(no issue)"} must say so in the register too`);
  }
});

/*
 * The rest drives the real capturePayPalOrder with a hand-written fetch,
 * so they exercise the real capture path with no PayPal network.
 */
const CREDENTIALS = {
  clientId: "test-client",
  clientSecret: "test-secret",
  reference: "REG123",
  amount: "5.00",
  currency: "USD",
  description: "Test registration",
};

/**
 * Builds a fetch that answers the token call and then the capture.
 *
 * @param {object} plan What to answer for the capture and the order read.
 * @return {Function} A fetch implementation.
 */
function fetchWith(plan) {
  const calls = [];
  const impl = async (url, init) => {
    const target = String(url);
    calls.push(`${init?.method || "GET"} ${target.replace(/^https:\/\/[^/]+/, "")}`);
    if (target.includes("/v1/oauth2/token")) {
      return new Response(JSON.stringify({access_token: "token"}), {
        status: 200, headers: {"content-type": "application/json"},
      });
    }
    if (target.endsWith("/capture")) {
      return new Response(JSON.stringify(plan.capture.body), {
        status: plan.capture.status,
        headers: {"content-type": "application/json"},
      });
    }
    return new Response(JSON.stringify(plan.order.body), {
      status: plan.order.status,
      headers: {"content-type": "application/json"},
    });
  };
  impl.calls = calls;
  return impl;
}

test("a declined capture throws, naming the decline", async () => {
  const fetchImpl = fetchWith({
    capture: {status: 422, body: DECLINED_BODY},
    // PayPal leaves the order open after a decline, so it can be retried.
    order: {status: 200, body: {id: "ORDER1", status: "APPROVED"}},
  });

  await assert.rejects(
    () => capturePayPalOrder({...CREDENTIALS, fetchImpl}, "ORDER1", "sandbox"),
    (error) => {
      assert.ok(error instanceof PayPalCaptureRefused);
      assert.equal(error.issue, "INSTRUMENT_DECLINED");
      assert.match(error.buyerMessage, /card was declined/i);
      return true;
    },
  );
});

test("a declined capture is never reported as a mismatch", async () => {
  // The old behaviour: a 422 re-read the order, found it not COMPLETED,
  // and called onVerificationMismatch, which produced "the amount or
  // currency did not match". A decline must not reach that path at all.
  let mismatchCalled = false;
  const fetchImpl = fetchWith({
    capture: {status: 422, body: DECLINED_BODY},
    order: {status: 200, body: {id: "ORDER1", status: "APPROVED"}},
  });

  await assert.rejects(
    () => capturePayPalOrder(
      {...CREDENTIALS, fetchImpl}, "ORDER1", "sandbox",
      () => {
        mismatchCalled = true;
      },
    ),
    (error) => error instanceof PayPalCaptureRefused,
  );
  assert.equal(mismatchCalled, false,
    "a declined card is not an amount or currency mismatch");
});

test("an order already captured is still verified, not refused", async () => {
  // The behaviour that has to survive: the money is taken, the retry
  // reads the completed order and confirms it rather than charging again.
  const completedOrder = {
    id: "ORDER2",
    status: "COMPLETED",
    purchase_units: [{
      reference_id: "REG123",
      payments: {
        captures: [{
          id: "CAPTURE2",
          status: "COMPLETED",
          custom_id: "REG123",
          amount: {value: "5.00", currency_code: "USD"},
        }],
      },
    }],
  };
  const fetchImpl = fetchWith({
    capture: {status: 422, body: ALREADY_BODY},
    order: {status: 200, body: completedOrder},
  });

  const result = await capturePayPalOrder(
    {...CREDENTIALS, fetchImpl}, "ORDER2", "sandbox",
  );
  assert.equal(result?.status, "COMPLETED");
  assert.equal(
    result?.purchase_units?.[0]?.payments?.captures?.[0]?.id, "CAPTURE2",
  );
  // It really did re-read the order rather than trusting the 422.
  assert.ok(fetchImpl.calls.some((c) => c.startsWith("GET /v2/checkout/orders/ORDER2")));
});

test("a second capture is never attempted after a refusal", async () => {
  const fetchImpl = fetchWith({
    capture: {status: 422, body: DECLINED_BODY},
    order: {status: 200, body: {id: "ORDER3", status: "APPROVED"}},
  });
  await assert.rejects(
    () => capturePayPalOrder({...CREDENTIALS, fetchImpl}, "ORDER3", "sandbox"),
    (error) => error instanceof PayPalCaptureRefused,
  );
  const captures = fetchImpl.calls.filter((c) => c.endsWith("/capture"));
  assert.equal(captures.length, 1, "the card is charged at most once");
});

test("an unreadable order after a 422 is a refusal, not a confirmation", async () => {
  // If PayPal will not tell us what the order is doing, the safe answer
  // is that nothing was confirmed; it is never read as a success.
  const fetchImpl = fetchWith({
    capture: {status: 422, body: DECLINED_BODY},
    order: {status: 500, body: {name: "INTERNAL_SERVER_ERROR"}},
  });
  await assert.rejects(
    () => capturePayPalOrder({...CREDENTIALS, fetchImpl}, "ORDER4", "sandbox"),
    (error) => error instanceof PayPalCaptureRefused,
  );
});
