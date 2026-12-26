const test = require("node:test");
const assert = require("node:assert/strict");
const {
  RACE_GROUP_CONFIG,
  assertGroupSize,
  groupDiscountPercent,
  priceGroup,
  priceGroupInCents,
  tierListCents,
} = require("../lib/raceGroupPricing.js");
const {RACE_REGISTRATION_PRICING} = require("../lib/racePricing.js");

/**
 * Builds a tier list, for example tiers({Regular: 3, VIP: 2}).
 * @param {object} counts How many participants of each tier.
 * @return {string[]} The tier of each participant, in order.
 */
function tiers(counts) {
  return Object.entries(counts).flatMap(
    ([tier, count]) => Array.from({length: count}, () => tier),
  );
}

test("the group minimum, maximum and rate live in one config", () => {
  assert.equal(RACE_GROUP_CONFIG.minParticipants, 5);
  assert.equal(RACE_GROUP_CONFIG.maxParticipants, 50);
  assert.equal(RACE_GROUP_CONFIG.discountBasisPoints, 1000);
  assert.equal(groupDiscountPercent(), 10);
});

test("prices are read from the shared tier table, never redeclared", () => {
  for (const [tier, price] of Object.entries(RACE_REGISTRATION_PRICING)) {
    assert.equal(tierListCents(tier, "KES"), price.kes * 100);
    assert.equal(tierListCents(tier, "USD"), price.usd * 100);
  }
});

test("4 participants are rejected and 5 are accepted", () => {
  assert.throws(() => assertGroupSize(4), /at least 5 participants/);
  assert.doesNotThrow(() => assertGroupSize(5));
  assert.doesNotThrow(() => assertGroupSize(50));
  assert.throws(() => assertGroupSize(51), /at most 50 participants/);
  assert.throws(() => assertGroupSize(0), /at least 5 participants/);
});

test("5 Regular costs KES 2,250 or USD 22.50", () => {
  const group = tiers({Regular: 5});
  const kes = priceGroup(group, "KES");
  assert.equal(kes.subtotal, 2500);
  assert.equal(kes.discount, 250);
  assert.equal(kes.total, 2250);

  const usd = priceGroup(group, "USD");
  assert.equal(usd.subtotal, 25);
  assert.equal(usd.discount, 2.5);
  assert.equal(usd.total, 22.5);
});

test("3 Regular and 2 VIP costs KES 3,150 or USD 31.50", () => {
  const group = tiers({Regular: 3, VIP: 2});
  const kes = priceGroup(group, "KES");
  assert.equal(kes.subtotal, 3500);
  assert.equal(kes.discount, 350);
  assert.equal(kes.total, 3150);

  const usd = priceGroup(group, "USD");
  assert.equal(usd.subtotal, 35);
  assert.equal(usd.discount, 3.5);
  assert.equal(usd.total, 31.5);
});

test("each participant's share reflects their own tier", () => {
  const priced = priceGroup(tiers({Regular: 3, VIP: 2}), "KES");
  // Regular 500 less ten percent, VIP 1000 less ten percent.
  assert.deepEqual(priced.shares, [450, 450, 450, 900, 900]);
  assert.equal(priced.shares.reduce((sum, share) => sum + share, 0), 3150);
});

test("shares always add up to the group total, in cents", () => {
  const mixes = [
    {Regular: 5},
    {Regular: 3, VIP: 2},
    {VVIP: 5},
    {Regular: 1, VIP: 1, VVIP: 3},
    {Regular: 17, VIP: 11, VVIP: 7},
    {Regular: 50},
    {VIP: 1},
  ];
  for (const mix of mixes) {
    for (const currency of ["KES", "USD"]) {
      const priced = priceGroupInCents(tiers(mix), currency);
      const summed = priced.shareCents.reduce((sum, cents) => sum + cents, 0);
      assert.equal(
        summed,
        priced.totalCents,
        `shares must sum to the total for ${JSON.stringify(mix)} in ${currency}`,
      );
      assert.ok(
        priced.shareCents.every(Number.isInteger),
        "every share must be a whole number of cents",
      );
      assert.equal(
        priced.subtotalCents - priced.discountCents,
        priced.totalCents,
      );
    }
  }
});

test("the discount is ten percent of the subtotal", () => {
  for (const mix of [{Regular: 5}, {Regular: 3, VIP: 2}, {VVIP: 9}]) {
    for (const currency of ["KES", "USD"]) {
      const priced = priceGroupInCents(tiers(mix), currency);
      assert.equal(
        priced.discountCents,
        Math.round(priced.subtotalCents / 10),
      );
    }
  }
});

test("a free school place cannot be priced inside a group", () => {
  assert.throws(
    () => priceGroupInCents(["Beneficiary school student"], "KES"),
    /paid registration type/,
  );
  assert.throws(
    () => priceGroupInCents(tiers({Regular: 4}).concat("Nonsense"), "KES"),
    /paid registration type/,
  );
});

test("an empty group cannot be priced", () => {
  assert.throws(() => priceGroupInCents([], "KES"), /at least one participant/);
});

test("re-pricing below the minimum keeps the discount", () => {
  // A group that loses people keeps its ten percent: the minimum is a
  // submission rule, not a condition the group must keep meeting.
  const priced = priceGroup(tiers({Regular: 2}), "KES");
  assert.equal(priced.subtotal, 1000);
  assert.equal(priced.discount, 100);
  assert.equal(priced.total, 900);
});
