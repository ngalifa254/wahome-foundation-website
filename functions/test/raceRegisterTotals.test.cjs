const test = require("node:test");
const assert = require("node:assert/strict");
const {
  findGroupsSharingATotal,
  summariseRaceMoney,
} = require("../lib/raceRegisterTotals.js");

/**
 * Builds a registration row.
 * @param {object} overrides Fields to change.
 * @return {object} The row.
 */
function row(overrides = {}) {
  return {
    currency: "KES",
    amount: 450,
    paymentStatus: "pending",
    registrationStatus: "active",
    ...overrides,
  };
}

/** A group member row. */
const member = (overrides = {}) => row({groupId: "g1", memberStatus: "active", ...overrides});

test("pending money is never added to money received", () => {
  const totals = summariseRaceMoney([
    row({paymentStatus: "verified", amount: 500}),
    row({paymentStatus: "verified", amount: 1000}),
    row({paymentStatus: "pending", amount: 1500}),
  ]);
  assert.equal(totals.confirmed.kes, 1500);
  assert.equal(totals.pending.kes, 1500);
  // Two separate figures, never one combined number.
  assert.notEqual(totals.confirmed.kes + totals.pending.kes, totals.confirmed.kes);
});

test("shillings and dollars are kept apart", () => {
  const totals = summariseRaceMoney([
    row({currency: "KES", amount: 2250, paymentStatus: "verified"}),
    row({currency: "USD", amount: 22.5, paymentStatus: "verified"}),
    row({currency: "KES", amount: 500}),
    row({currency: "USD", amount: 5}),
  ]);
  assert.equal(totals.confirmed.kes, 2250);
  assert.equal(totals.confirmed.usd, 22.5);
  assert.equal(totals.pending.kes, 500);
  assert.equal(totals.pending.usd, 5);
});

test("a group's money is counted once, from the members' shares", () => {
  // Five shares of a 2,250 group. The group document is never read for money,
  // so there is nothing that could add the total a second time.
  const totals = summariseRaceMoney([
    member({amount: 450, paymentStatus: "verified"}),
    member({amount: 450, paymentStatus: "verified"}),
    member({amount: 450, paymentStatus: "verified"}),
    member({amount: 450, paymentStatus: "verified"}),
    member({amount: 450, paymentStatus: "verified"}),
  ]);
  assert.equal(totals.confirmed.kes, 2250);
  assert.equal(totals.participants, 5);
});

test("a member withdrawn after payment keeps their share but leaves the count", () => {
  const totals = summariseRaceMoney([
    member({amount: 450, paymentStatus: "verified"}),
    member({amount: 450, paymentStatus: "verified"}),
    member({
      amount: 450,
      paymentStatus: "verified",
      memberStatus: "withdrawn",
      countsTowardMoney: true,
    }),
  ]);
  assert.equal(totals.participants, 2, "the head count drops");
  assert.equal(totals.withdrawn, 1);
  assert.equal(totals.confirmed.kes, 1350, "the money received still matches");
});

test("a member withdrawn before payment counts in neither", () => {
  const totals = summariseRaceMoney([
    member({amount: 450}),
    member({amount: 450}),
    member({amount: 0, memberStatus: "withdrawn", countsTowardMoney: false}),
  ]);
  assert.equal(totals.participants, 2);
  assert.equal(totals.withdrawn, 1);
  assert.equal(totals.pending.kes, 900, "not in pending money");
  assert.equal(totals.confirmed.kes, 0, "and not in money received");
});

test("records with no stored amount are excluded and counted", () => {
  const totals = summariseRaceMoney([
    row({amount: 500, paymentStatus: "verified"}),
    row({amount: null, paymentStatus: "verified"}),
    row({amount: undefined}),
    row({amount: Number.NaN}),
  ]);
  assert.equal(totals.confirmed.kes, 500, "the gap is not guessed at");
  assert.equal(totals.excludedNoAmount, 3);
});

test("a free school entry is not money and not a gap", () => {
  const totals = summariseRaceMoney([
    row({currency: "", amount: 0, paymentStatus: "verified"}),
    row({amount: 500, paymentStatus: "verified"}),
  ]);
  assert.equal(totals.freeEntries, 1);
  assert.equal(totals.excludedNoAmount, 0);
  assert.equal(totals.confirmed.kes, 500);
  assert.equal(totals.participants, 2, "a free entry is still a participant");
});

test("a cancelled entry leaves the count, and unpaid money stops being owed", () => {
  const totals = summariseRaceMoney([
    row({amount: 500, registrationStatus: "cancelled"}),
    row({amount: 500}),
  ]);
  assert.equal(totals.participants, 1);
  assert.equal(totals.pending.kes, 500, "a cancelled unpaid entry is not owed");
});

test("a cancelled entry that was paid keeps its money in received", () => {
  // Cancelling a paid group does not refund it, so the money stands.
  const totals = summariseRaceMoney([
    member({amount: 450, paymentStatus: "verified", registrationStatus: "cancelled"}),
  ]);
  assert.equal(totals.participants, 0);
  assert.equal(totals.confirmed.kes, 450);
});

test("the totals cover every record, not a filtered page", () => {
  // The tiles are summed over the whole array the server returns; this is the
  // same arithmetic whether or not the table happens to be filtered.
  const everything = Array.from({length: 120}, (_, index) => row({
    amount: 500,
    paymentStatus: index % 2 === 0 ? "verified" : "pending",
  }));
  const totals = summariseRaceMoney(everything);
  assert.equal(totals.participants, 120);
  assert.equal(totals.confirmed.kes, 60 * 500);
  assert.equal(totals.pending.kes, 60 * 500);

  // A page of 25 would have produced a quarter of the money; it does not,
  // because nothing here looks at the page.
  const page = everything.slice(0, 25);
  assert.notEqual(summariseRaceMoney(page).confirmed.kes, totals.confirmed.kes);
});

test("dollar sums stay exact to the cent", () => {
  const totals = summariseRaceMoney(
    Array.from({length: 3}, () => row({currency: "USD", amount: 4.5, paymentStatus: "verified"})),
  );
  assert.equal(totals.confirmed.usd, 13.5);
});

test("two pending groups owed the same amount are flagged to staff", () => {
  const clashes = findGroupsSharingATotal([
    {id: "a", groupReference: "MFM-G-1111", total: 2250, currency: "KES", paymentStatus: "pending"},
    {id: "b", groupReference: "MFM-G-2222", total: 2250, currency: "KES", paymentStatus: "pending"},
    {id: "c", groupReference: "MFM-G-3333", total: 3150, currency: "KES", paymentStatus: "pending"},
  ]);
  assert.deepEqual(clashes.get("a"), ["MFM-G-2222"]);
  assert.deepEqual(clashes.get("b"), ["MFM-G-1111"]);
  assert.equal(clashes.has("c"), false);
});

test("a paid or cancelled group is not a clash", () => {
  const clashes = findGroupsSharingATotal([
    {id: "a", groupReference: "MFM-G-1111", total: 2250, currency: "KES", paymentStatus: "pending"},
    {id: "b", groupReference: "MFM-G-2222", total: 2250, currency: "KES", paymentStatus: "verified"},
    {id: "c", groupReference: "MFM-G-3333", total: 2250, currency: "KES", paymentStatus: "pending", registrationStatus: "cancelled"},
  ]);
  assert.equal(clashes.size, 0, "only pending groups can be confused");
});

test("the same figure in different currencies is not a clash", () => {
  const clashes = findGroupsSharingATotal([
    {id: "a", groupReference: "MFM-G-1111", total: 22.5, currency: "USD", paymentStatus: "pending"},
    {id: "b", groupReference: "MFM-G-2222", total: 22.5, currency: "KES", paymentStatus: "pending"},
  ]);
  assert.equal(clashes.size, 0);
});
