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
    Regular: {kes: 500, usd: 4},
    VIP: {kes: 1000, usd: 8},
    VVIP: {kes: 1500, usd: 12},
  });
  assert.equal(getRaceTierPricing("Beneficiary school student"), null);
});

test("race order amounts come from the stored tier and ignore caller amount or tier", async (t) => {
  for (const [tier, amount] of [["Regular", "4.00"], ["VIP", "8.00"], ["VVIP", "12.00"]]) {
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
      amount: "4.00",
      currency: "USD",
      reference: "reg-123",
      description: "Miles for Minds Run 2027 registration",
    });
    return {
      id: "capture-123",
      status: "COMPLETED",
      reference_id: "reg-123",
      amount: {currency_code: "USD", value: "4.00"},
    };
  });
  assert.equal(result.capture.id, "capture-123");
  assert.deepEqual(result.paymentFields, {feeKes: 500, feeUsd: 4});
});

test("wrong mocked PayPal amount or currency cannot verify or return payment fields", async () => {
  for (const amount of [
    {currency_code: "USD", value: "8.00"},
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
