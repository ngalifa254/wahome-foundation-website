const test = require("node:test");
const assert = require("node:assert/strict");
const {
  RACE_REGISTRATION_PRICING,
  createRaceOrderForRegistration,
  getRaceTierPricing,
  isMatchingRaceCapture,
  verifiedRacePaymentFields,
  verifyRacePayment,
} = require("../lib/racePricing.js");

test("the shared registration pricing table is the sole tier price map", () => {
  assert.deepEqual(RACE_REGISTRATION_PRICING, {
    Regular: {kes: 500, usd: 5},
    VIP: {kes: 1000, usd: 10},
    VVIP: {kes: 1500, usd: 15},
  });
  assert.equal(getRaceTierPricing("Beneficiary school student"), null);
});

test("race order amounts come from the stored tier and ignore caller amount or tier", async (t) => {
  for (const [tier, amount] of [["Regular", "5.00"], ["VIP", "10.00"], ["VVIP", "15.00"]]) {
    await t.test(tier, async () => {
      let paypalInput;
      const {order, amountUsd} = await createRaceOrderForRegistration(
        {registrationTier: tier, amount: 999, tier: "VVIP"},
        "reg-123",
        async (input) => {
          paypalInput = input;
          return {id: "mock-order"};
        },
      );
      assert.deepEqual(order, {id: "mock-order"});
      assert.equal(amountUsd, Number(amount));
      assert.equal(paypalInput.amount, amount);
      assert.equal(paypalInput.currency, "USD");
      assert.equal(paypalInput.reference, "reg-123");
    });
  }
});

test("free student registration cannot create a PayPal order", async () => {
  let called = false;
  await assert.rejects(
    createRaceOrderForRegistration({registrationTier: "Beneficiary school student"}, "reg-free", async () => {
      called = true;
    }),
    /not eligible for PayPal checkout/,
  );
  assert.equal(called, false);
});

test("matching mocked PayPal captures verify and record actual USD with the tier KES list price", async () => {
  const result = await verifyRacePayment("Regular", "reg-123", "order-123", async (input) => {
    assert.deepEqual(input, {
      amount: "5.00",
      currency: "USD",
      reference: "reg-123",
      description: "Miles for Minds Run 2027 registration",
    });
    return {
      id: "capture-123",
      status: "COMPLETED",
      reference_id: "reg-123",
      amount: {currency_code: "USD", value: "5.00"},
      payer_email: "payer@example.com",
    };
  });
  assert.equal(result.capture.id, "capture-123");
  assert.deepEqual(result.paymentFields, {feeKes: 500, feeUsd: 5});
  assert.equal(result.payerEmail, "payer@example.com");
});

test("a capture with no payer email verifies and reports the email as null", async () => {
  const result = await verifyRacePayment("VIP", "reg-456", "order-456", async () => ({
    id: "capture-456",
    status: "COMPLETED",
    reference_id: "reg-456",
    amount: {currency_code: "USD", value: "10.00"},
  }));
  assert.deepEqual(result.paymentFields, {feeKes: 1000, feeUsd: 10});
  assert.equal(result.payerEmail, null);
});

test("wrong mocked PayPal amount or currency cannot verify or return payment fields", async () => {
  for (const amount of [
    // Another tier's real price is the mistake most worth catching.
    {currency_code: "USD", value: "10.00"},
    {currency_code: "KES", value: "500.00"},
  ]) {
    await assert.rejects(
      verifyRacePayment("Regular", "reg-123", "order-123", async () => ({
        status: "COMPLETED",
        custom_id: "reg-123",
        amount,
      })),
      /did not match this registration package/,
    );
  }
});

test("reconciliation and webhook success fields preserve each tier's KES list price", () => {
  for (const tier of ["Regular", "VIP", "VVIP"]) {
    const pricing = getRaceTierPricing(tier);
    const captured = formatAmount(pricing.usd);
    const fields = verifiedRacePaymentFields(tier, captured);
    assert.equal(fields.feeKes, pricing.kes);
    assert.equal(fields.feeUsd, pricing.usd);
  }
});

function formatAmount(value) {
  return value.toFixed(2);
}
